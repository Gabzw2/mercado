// Regras do app para ler e gravar listas e itens. Não sabe onde os dados ficam:
// recebe um "backend" (Firebase, banco da página no Claude ou local).
//
// Contrato do backend:
//   newId(collection)          -> string
//   write(ops)                 -> Promise. A tela é atualizada na hora pelo próprio backend;
//                                 a promessa termina sem esperar o servidor. Erros do servidor
//                                 chegam depois por onWriteError.
//   listen(onData, onError)    -> função para parar; onData({ lists, items })
//   onWriteError(callback)
//   auth: { onAuth(cb), signIn(pin), signOut(), needsPin(): Promise<bool>, createPin(pin) }
//   ops = [{ type: "set" | "update" | "delete", collection, id, data? }]

import { LISTS, ITEMS } from "./collections.js";
import { buildClosing, buildItem, buildList, LIMITS, ValidationError } from "./records.js";
import { cleanText, isValidMonth, MAX_PRICE, nameKey, readPrice, splitQuantity, toQty } from "./format.js";
import { itemsOfList } from "./stats.js";

/** Preço vindo de um backup: aceita número válido ou texto de preço; o resto invalida o registro. */
function backupPrice(value) {
  if (value === undefined || value === null || value === "") return 0;
  if (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= MAX_PRICE) return value;
  if (typeof value === "string") {
    const read = readPrice(value);
    if (read.ok) return read.value;
  }
  throw new Error("preço inválido");
}

export function createRepository(backend) {
  let state = { lists: [], items: [], ready: false, error: null };
  const listeners = new Set();
  let stopListening = null;

  function emit() {
    for (const fn of listeners) fn(state);
  }

  function getList(id) {
    return state.lists.find((l) => l.id === id) ?? null;
  }

  function requireList(id) {
    const list = getList(id);
    if (!list) throw new ValidationError("Essa lista não existe mais.");
    return list;
  }

  return {
    get state() {
      return state;
    },
    getList,
    auth: backend.auth,

    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    onWriteError: (cb) => backend.onWriteError(cb),

    start() {
      if (stopListening) return;
      state = { ...state, error: null };
      stopListening = backend.listen(
        ({ lists, items, synced = true }) => {
          // Item cuja lista não existe mais (apagada em outro celular) não entra em telas nem somas.
          const listIds = new Set(lists.map((l) => l.id));
          state = { lists, items: items.filter((i) => listIds.has(i.list_id)), synced, ready: true, error: null };
          emit();
        },
        (error) => {
          // O banco encerra a escuta quando dá erro: solta a escuta velha para start() poder ligar de novo.
          stopListening?.();
          stopListening = null;
          state = { ...state, error };
          emit();
        },
      );
    },

    stop() {
      stopListening?.();
      stopListening = null;
      state = { lists: [], items: [], ready: false, error: null };
      emit();
    },

    /** Cria a lista. Se copyFromId vier, copia os itens daquela lista (desmarcados, com os preços). */
    async createList(input, copyFromId = "") {
      const id = backend.newId(LISTS);
      const data = buildList(input);
      const list = { id, ...data };
      const ops = [{ type: "set", collection: LISTS, id, data }];
      if (copyFromId) {
        requireList(copyFromId);
        const base = Date.now();
        itemsOfList(state.items, copyFromId).forEach((item, index) => {
          ops.push({
            type: "set",
            collection: ITEMS,
            id: backend.newId(ITEMS),
            data: buildItem({ ...item, list, is_bought: false, created_at: base + index }),
          });
        });
      }
      await backend.write(ops);
      return id;
    },

    /** Troca o mercado da lista e de todos os itens dela (usado na comparação de preços). */
    async updateListStore(listId, store) {
      requireList(listId);
      const value = cleanText(store, LIMITS.store);
      const ops = [{ type: "update", collection: LISTS, id: listId, data: { store: value } }];
      for (const item of itemsOfList(state.items, listId)) {
        if (item.store !== value) ops.push({ type: "update", collection: ITEMS, id: item.id, data: { store: value } });
      }
      await backend.write(ops);
    },

    /** Guarda o valor pago no caixa e a observação do fim da compra. */
    async updateListClosing(listId, input) {
      requireList(listId);
      await backend.write([{ type: "update", collection: LISTS, id: listId, data: buildClosing(input) }]);
    },

    async deleteList(listId) {
      const ops = itemsOfList(state.items, listId).map((item) => ({ type: "delete", collection: ITEMS, id: item.id }));
      ops.push({ type: "delete", collection: LISTS, id: listId });
      await backend.write(ops);
    },

    async addItem(listId, input) {
      const list = requireList(listId);
      const id = backend.newId(ITEMS);
      await backend.write([{ type: "set", collection: ITEMS, id, data: buildItem({ ...input, list }) }]);
      return id;
    },

    /** Espera a lista aparecer nos dados (o banco do Claude avisa um instante depois de gravar). */
    waitForList(id, timeout = 4000) {
      if (getList(id)) return Promise.resolve(true);
      return new Promise((resolve) => {
        const stop = () => {
          listeners.delete(check);
          clearTimeout(timer);
        };
        const check = () => getList(id) && (stop(), resolve(true));
        const timer = setTimeout(() => (stop(), resolve(false)), timeout);
        listeners.add(check);
      });
    },

    /**
     * Recoloca itens apagados (botão "Desfazer"), com o mesmo id e o mercado atual da lista.
     * Pula os que a lista já não tem como receber: lista apagada ou item com o mesmo nome já de volta.
     */
    async restoreItems(items) {
      const ops = items
        .filter((item) => getList(item.list_id))
        .filter((item) => !itemsOfList(state.items, item.list_id).some((i) => nameKey(i.name) === nameKey(item.name)))
        .map((item) => ({
          type: "set",
          collection: ITEMS,
          id: item.id,
          data: buildItem({ ...item, list: getList(item.list_id) }),
        }));
      if (ops.length) await backend.write(ops);
      return ops.length;
    },

    async setBought(itemId, isBought) {
      if (!state.items.some((i) => i.id === itemId)) return;
      await backend.write([{ type: "update", collection: ITEMS, id: itemId, data: { is_bought: Boolean(isBought) } }]);
    },

    /** priceText é o que a pessoa digitou; texto inválido lança ValidationError com a mensagem. */
    async setPrice(itemId, priceText) {
      const item = state.items.find((i) => i.id === itemId);
      if (!item) return;
      const { price } = buildItem({ ...item, list: requireList(item.list_id), price: String(priceText) });
      if (price === Number(item.price)) return;
      await backend.write([{ type: "update", collection: ITEMS, id: itemId, data: { price } }]);
    },

    async setQty(itemId, qty) {
      const item = state.items.find((i) => i.id === itemId);
      if (!item || toQty(qty) === toQty(item.qty)) return;
      await backend.write([{ type: "update", collection: ITEMS, id: itemId, data: { qty: toQty(qty) } }]);
    },

    async deleteItems(itemIds) {
      await backend.write(itemIds.map((id) => ({ type: "delete", collection: ITEMS, id })));
    },

    /**
     * Importa um backup (formato do arquivo exportado do Base44: { listas: [...], itens: [...] }).
     * Registros quebrados são pulados e contados, nunca derrubam a importação inteira.
     */
    async importBackup(json) {
      if (!json || typeof json !== "object" || !Array.isArray(json.listas) || !Array.isArray(json.itens)) {
        throw new ValidationError("Esse arquivo não é um backup do Mercado do Mês.");
      }
      const ops = [];
      const newLists = new Map();
      let skipped = 0;
      for (const old of json.listas) {
        try {
          if (!old || typeof old !== "object" || !old.old_id || !isValidMonth(old.month)) throw new Error();
          if (newLists.has(String(old.old_id))) throw new Error(); // id repetido no arquivo
          const id = backend.newId(LISTS);
          const data = buildList({ ...old, created_at: Date.parse(old.created_at) });
          newLists.set(String(old.old_id), { id, ...data });
          ops.push({ type: "set", collection: LISTS, id, data });
        } catch {
          skipped += 1;
        }
      }
      let imported = 0;
      for (const old of json.itens) {
        try {
          const list = old && newLists.get(String(old.list_old_id));
          if (!list) throw new Error();
          const created = Date.parse(old.created_at);
          const parsed = splitQuantity(old.name);
          ops.push({
            type: "set",
            collection: ITEMS,
            id: backend.newId(ITEMS),
            data: buildItem({ ...old, ...parsed, qty: Number.isInteger(old.qty) && old.qty >= 1 && old.qty <= 99 ? old.qty : parsed.qty, price: backupPrice(old.price), list, created_at: (Number.isFinite(created) ? created : Date.now()) + imported }),
          });
          imported += 1;
        } catch {
          skipped += 1;
        }
      }
      if (!ops.length) throw new ValidationError("Nenhuma lista válida encontrada no arquivo.");
      await backend.write(ops);
      return { lists: newLists.size, items: imported, skipped };
    },
  };
}
