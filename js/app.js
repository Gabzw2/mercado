// Ponto de entrada: escolhe o banco, controla o PIN, desenha as telas e trata os toques.

import { CONFIG, isFirebaseConfigured, isInsideClaude, isLocalhost } from "./config.js";
import { DEFAULT_CATEGORY, isValidCategory } from "./categories.js";
import { createRepository } from "./repository.js";
import { buildClosing } from "./records.js";
import { createPriceSaver } from "./price-saver.js";
import { currentRoute, go, listHash } from "./router.js";
import { currentMonth, monthLabel, nameKey, priceToInput, splitQuantity, toQty } from "./format.js";
import { distinctStores, itemHistory, itemsOfList, paidOf } from "./stats.js";
import { confirmAction, esc, friendlyError, hideActionToast, toast } from "./ui.js";
import { renderHome } from "./views/home.js";
import { renderList, SEARCH_MAX, suggestionText } from "./views/list.js";
import { renderCompare } from "./views/compare.js";
import { renderStores } from "./views/stores.js";
import { renderMessage, renderPin } from "./views/pin.js";

const LOAD_TIMEOUT = 10_000;
const UNDO_WINDOW = 7_000;
const QTY_SAVE_DELAY = 450;

const view = document.getElementById("view");
const nav = document.getElementById("nav");
const offlineBanner = document.getElementById("offline");

const ui = {
  booting: true,
  authed: null, // null = verificando, false = pedir PIN, true = dentro
  pin: "",
  pinStep: "unlock", // unlock | create | confirm
  firstPin: "",
  pinChecking: false,
  pinError: "",
  filter: "all",
  searchText: "",
  draft: { name: "", price: "", category: DEFAULT_CATEGORY, categoryChosen: false, suggestedPrice: 0 },
  selectedMonth: null,
  slowLoad: false,
};

const busy = new Set(); // ações que não podem rodar duas vezes ao mesmo tempo (clique duplo)
let repo = null;
let undoBag = { items: [], timer: null };
const pendingBought = new Map(); // toque no check ainda não refletido pelo banco
const recentlyAdded = new Map(); // nome -> horário, contra Enter duplo antes do banco responder
let lastAdd = null; // para devolver o texto ao campo se o banco recusar a gravação
const pendingQty = new Map(); // quantidade tocada no − / + e ainda não gravada (a tela já mostra)
const qtyTimers = new Map();
let loadTimer = null;

const prices = createPriceSaver({
  save: (id, text) => repo.setPrice(id, text),
  onInvalid: (message) => {
    toast(message, { error: true });
    render(); // devolve o valor que está salvo
  },
  onError: (error) => toast(friendlyError(error), { error: true }),
});

// ---------- Desenho ----------

function render() {
  const focus = captureFocus();
  const route = currentRoute();
  const state = repo?.state;
  const inside = repo && ui.authed && state.ready && !state.error;

  nav.hidden = !inside;
  for (const link of nav.querySelectorAll("a")) {
    link.toggleAttribute("aria-current", link.dataset.route === (route.name === "list" ? "home" : route.name));
  }

  view.innerHTML = screenHtml(route, state);
  document.title = route.name === "list" && inside && repo.getList(route.id) ? `${repo.getList(route.id).name} · Mercado do Mês` : "Mercado do Mês";

  if (inside && route.name === "list") {
    const form = view.querySelector('[data-form="add-item"]');
    if (form) {
      form.elements.name.value = ui.draft.name;
      form.elements.price.value = ui.draft.price;
    }
  }
  restoreFocus(focus);
  announceSearch();
}

/** Atualiza só os resultados da busca (lista, contador e X), sem recriar o campo de busca. */
function refreshSearchResults() {
  const fresh = document.createElement("template");
  fresh.innerHTML = screenHtml(currentRoute(), repo.state);
  const oldLines = view.querySelector(".lines");
  const newLines = fresh.content.querySelector(".lines");
  const oldBar = view.querySelector(".search");
  const newBar = fresh.content.querySelector(".search");
  if (!oldLines || !newLines || !oldBar || !newBar) return render();
  oldLines.replaceWith(newLines);
  for (const el of oldBar.querySelectorAll(".search-count, .search-clear")) el.remove();
  oldBar.append(...newBar.querySelectorAll(".search-count, .search-clear"));
  announceSearch();
}

/** Região fixa (index.html) para leitores de tela ouvirem quantos itens a busca achou. */
function announceSearch() {
  const status = document.getElementById("sr-status");
  const count = view.querySelector(".search-count")?.textContent;
  const found = Number(count?.split(" ")[0]);
  const text = ui.searchText.trim() && count ? (found === 1 ? "1 item encontrado" : `${found} itens encontrados`) : "";
  if (status && status.textContent !== text) status.textContent = text;
}

function screenHtml(route, state) {
  if (ui.booting) return loading();
  if (!repo) return renderMessage("Falta configurar", "Abra este app pelo link do Claude, ou configure o Firebase em js/config.js (passo a passo no README).");
  if (ui.authed === null) return loading();
  if (!ui.authed) {
    return renderPin({ length: CONFIG.pinLength, typed: ui.pin.length, checking: ui.pinChecking, error: ui.pinError, step: ui.pinStep });
  }
  if (state.error) {
    return renderMessage("Não foi possível abrir a lista", friendlyError(state.error), `<button type="button" class="btn" data-action="reload">Tentar de novo</button>`);
  }
  if (!state.ready) return loading();
  if (route.name === "list") {
    return renderList(repo.getList(route.id), withPendingChanges(state.items), {
      filter: ui.filter,
      searchText: ui.searchText,
      draftCategory: ui.draft.category,
      suggestedPrice: ui.draft.suggestedPrice,
      suggestions: [...itemHistory(state.items).values()],
    });
  }
  if (route.name === "compare") return renderCompare(state, { selectedMonth: ui.selectedMonth });
  if (route.name === "stores") return renderStores(state);
  // Só oferece importar depois de ver o servidor: o cache vazio de um celular novo não é "sem listas".
  return renderHome(state, { canImport: state.lists.length === 0 && state.synced !== false });
}

/** Mostra na hora os toques ainda não confirmados pelo banco (check e quantidade). */
function withPendingChanges(items) {
  for (const [id, value] of pendingBought) {
    const item = items.find((i) => i.id === id);
    if (!item || item.is_bought === value) pendingBought.delete(id);
  }
  for (const [id, value] of pendingQty) {
    const item = items.find((i) => i.id === id);
    if (!qtyTimers.has(id) && (!item || toQty(item.qty) === value)) pendingQty.delete(id);
  }
  if (!pendingBought.size && !pendingQty.size) return items;
  return items.map((item) =>
    pendingBought.has(item.id) || pendingQty.has(item.id)
      ? { ...item, is_bought: pendingBought.get(item.id) ?? item.is_bought, qty: pendingQty.get(item.id) ?? item.qty }
      : item,
  );
}

function loading() {
  return `
    <section class="band hero hero-slim"><p class="brand">Mercado do Mês</p><div class="skel skel-title"></div></section>
    <section class="band body">
      ${ui.slowLoad ? `<p class="empty small">Está demorando para carregar a lista. Confira a internet; ela aparece sozinha quando a conexão voltar.</p>` : ""}
      <div class="skel"></div><div class="skel tall"></div><div class="skel"></div>
    </section>`;
}

/** Guarda o campo em que a pessoa está digitando para redesenhar a tela sem perder o foco. */
function captureFocus() {
  const el = document.activeElement;
  if (!el || !view.contains(el) || el.tagName !== "INPUT") return null;
  const itemId = el.closest("[data-id]")?.dataset.id;
  if (el.hasAttribute("data-price") ? !itemId : !el.id) return null; // campo sem identificação: não dá para devolver o foco
  const selector = el.hasAttribute("data-price") ? `[data-id="${CSS.escape(itemId)}"] [data-price]` : `#${CSS.escape(el.id)}`;
  return { selector, value: el.value, start: el.selectionStart, end: el.selectionEnd };
}

function restoreFocus(saved) {
  if (!saved) return;
  const el = view.querySelector(saved.selector);
  if (!el) return;
  el.value = saved.value;
  el.focus({ preventScroll: true });
  try {
    el.setSelectionRange(saved.start, saved.end);
  } catch {
    /* campo sem seleção de texto */
  }
}

// ---------- Ações ----------

/** Roda uma ação uma vez só por vez e mostra erro amigável se falhar. */
async function run(key, task) {
  if (busy.has(key)) return;
  busy.add(key);
  try {
    await task();
  } catch (error) {
    if (error?.name !== "ValidationError") console.error(error);
    toast(friendlyError(error), { error: true });
  } finally {
    busy.delete(key);
  }
}

const actions = {
  "pin-key": (el) => pressPin(el.dataset.value),
  "pin-erase": () => editPin(ui.pin.slice(0, -1)),
  "pin-clear": () => editPin(""),
  reload: () => location.reload(),
  "sign-out": () =>
    run("sign-out", async () => {
      flushPending();
      const unsent = await repo.auth.hasUnsentChanges?.().catch(() => true);
      const message = unsent
        ? "Este celular está sem internet ou ainda não enviou tudo. Se sair agora, o que você marcou e anotou desde a última conexão será perdido. Para entrar de novo vai precisar do PIN e de internet."
        : "Para entrar de novo vai precisar do PIN da família.";
      const ok = await confirmAction({ title: "Sair neste celular?", message, confirmLabel: unsent ? "Sair e perder" : "Sair" });
      if (ok) await repo.auth.signOut();
    }),
  "clear-search": () => {
    document.activeElement?.blur(); // senão o texto antigo do campo volta ao redesenhar
    ui.searchText = "";
    render();
    view.querySelector("#search")?.focus();
  },
  "add-from-search": async () => {
    // Adiciona de verdade o que foi procurado (o rascunho da barra de baixo não é mexido)
    document.activeElement?.blur();
    const text = ui.searchText;
    const known = itemHistory(repo.state.items).get(nameKey(splitQuantity(text).name));
    if (await addNamed(currentRoute().id, text, "", known?.category ?? DEFAULT_CATEGORY)) {
      ui.searchText = "";
      render();
      toast(`“${splitQuantity(text).name}” adicionado`);
    }
  },
  filter: (el) => {
    ui.filter = el.dataset.value;
    render();
  },
  category: (el) => {
    ui.draft.categoryChosen = true; // escolha da pessoa vale mais que a sugestão
    selectCategory(el.dataset.value);
  },
  "select-month": (el) => {
    ui.selectedMonth = el.dataset.value;
    render();
  },
  toggle: (el) => {
    const item = findItem(el);
    if (!item) return;
    navigator.vibrate?.(8);
    const next = !(pendingBought.get(item.id) ?? item.is_bought); // toques rápidos alternam de verdade
    pendingBought.set(item.id, next);
    repo.setBought(item.id, next).catch((error) => {
      pendingBought.delete(item.id);
      toast(friendlyError(error), { error: true });
      render();
    });
    render();
  },
  "qty-plus": (el) => changeQty(el, +1),
  "qty-minus": (el) => changeQty(el, -1),
  "delete-item": (el) => {
    const item = findItem(el);
    if (item) run(`delete:${item.id}`, () => deleteWithUndo(item));
  },
  "delete-list": () => {
    const list = repo.getList(currentRoute().id);
    if (!list) return;
    run("delete-list", async () => {
      const count = itemsOfList(repo.state.items, list.id).length;
      const ok = await confirmAction({
        title: "Excluir esta lista?",
        message: `“${list.name}” e ${count === 1 ? "1 item" : `${count} itens`} serão apagados. Isso não pode ser desfeito.`,
        confirmLabel: "Excluir",
        danger: true,
      });
      if (!ok) return;
      await repo.deleteList(list.id);
      go("#inicio", render);
      toast("Lista excluída");
    });
  },
  "open-new-list": () => openNewListDialog(),
  "open-store": () => openStoreDialog(),
  "open-closing": () => openClosingDialog(),
};

/** − e +: a tela muda na hora; grava uma vez quando a pessoa para de tocar (toques rápidos somam). */
function changeQty(el, delta) {
  const item = findItem(el);
  if (!item) return;
  const current = toQty(pendingQty.get(item.id) ?? item.qty);
  const next = toQty(current + delta);
  if (next === current) return;
  pendingQty.set(item.id, next);
  clearTimeout(qtyTimers.get(item.id));
  qtyTimers.set(item.id, setTimeout(() => saveQty(item.id), QTY_SAVE_DELAY));
  render();
}

async function saveQty(id) {
  clearTimeout(qtyTimers.get(id));
  qtyTimers.delete(id);
  const qty = pendingQty.get(id);
  if (qty === undefined) return;
  try {
    await repo.setQty(id, qty);
  } catch (error) {
    toast(friendlyError(error), { error: true });
  } finally {
    render(); // o pendente só sai quando o banco mostrar o mesmo número (withPendingChanges)
  }
}

function flushPending() {
  prices.flushAll();
  for (const id of [...qtyTimers.keys()]) saveQty(id);
}

function findItem(el) {
  const id = el.closest("[data-id]")?.dataset.id;
  return repo.state.items.find((i) => i.id === id) ?? null;
}

/** Apaga e oferece "Desfazer" para tudo que foi apagado nos últimos segundos. */
async function deleteWithUndo(item) {
  recentlyAdded.delete(`${item.list_id}:${nameKey(item.name)}`);
  prices.cancel(item.id);
  clearTimeout(qtyTimers.get(item.id));
  qtyTimers.delete(item.id);
  pendingQty.delete(item.id);
  await repo.deleteItems([item.id]);
  clearTimeout(undoBag.timer);
  undoBag.items.push(item);
  undoBag.timer = setTimeout(() => (undoBag = { items: [], timer: null }), UNDO_WINDOW);
  const count = undoBag.items.length;
  toast(count === 1 ? `“${item.name}” removido` : `${count} itens removidos`, {
    action: {
      label: "Desfazer",
      run: () =>
        run("restore", async () => {
          const toRestore = undoBag.items;
          undoBag = { items: [], timer: null };
          const restored = await repo.restoreItems(toRestore);
          if (restored < toRestore.length) toast("Alguns itens não voltaram: a lista foi apagada ou o item já está nela.", { error: true });
        }),
    },
  });
}

function selectCategory(value) {
  if (!isValidCategory(value)) return;
  ui.draft.category = value;
  for (const chip of view.querySelectorAll('[data-action="category"]')) {
    chip.setAttribute("aria-checked", String(chip.dataset.value === value));
  }
}

// ---------- PIN ----------

function editPin(next) {
  if (ui.pinChecking) return;
  ui.pin = next;
  ui.pinError = "";
  render();
}

function pressPin(digit) {
  if (ui.pinChecking || ui.pin.length >= CONFIG.pinLength) return;
  ui.pin += digit;
  ui.pinError = "";
  if (ui.pin.length < CONFIG.pinLength) return render();

  const pin = ui.pin;
  ui.pin = "";
  if (ui.pinStep === "create") {
    ui.firstPin = pin;
    ui.pinStep = "confirm";
    return render();
  }
  if (ui.pinStep === "confirm" && pin !== ui.firstPin) {
    ui.pinStep = "create";
    ui.firstPin = "";
    ui.pinError = "Os PINs não batem. Crie de novo.";
    return render();
  }
  ui.pinChecking = true;
  render();
  const attempt = ui.pinStep === "confirm" ? repo.auth.createPin(pin) : repo.auth.signIn(pin);
  attempt
    .catch((error) => {
      ui.pinError =
        error?.code === "pin/exists"
          ? "O PIN já foi criado em outro celular. Digite o PIN."
          : error?.code === "pin/owner-only"
            ? "Só quem criou a página cria o PIN. Peça para ele abrir o app primeiro."
            : friendlyError(error);
      if (error?.code === "pin/exists") ui.pinStep = "unlock";
      else if (error?.code === "pin/missing" || ui.pinStep === "confirm") ui.pinStep = "create";
    })
    .finally(() => {
      ui.pinChecking = false;
      render();
    });
}

// ---------- Adicionar item ----------

/**
 * Adiciona um item a partir do texto digitado ("2 pão de forma" -> Pão de forma, 2).
 * Preço vazio usa o último preço conhecido do item. Devolve true se adicionou.
 * Usado pela barra de adicionar e pelo botão "Adicionar “X”" da busca.
 */
async function addNamed(listId, rawText, typedPrice, category) {
  const { name, qty } = splitQuantity(rawText);
  if (!name) {
    toast("Escreva o nome do item.", { error: true });
    return false;
  }
  const key = `${listId}:${nameKey(name)}`;
  const existing = itemsOfList(repo.state.items, listId).find((i) => nameKey(i.name) === nameKey(name));
  if (existing) {
    toast(`“${existing.name}” já está nesta lista.`, {
      action: {
        label: `Somar +${qty}`,
        run: () => {
          const now = repo.state.items.find((i) => i.id === existing.id);
          if (!now) return;
          // Soma junto com os toques de − e + ainda não gravados, e grava uma vez só.
          const current = toQty(pendingQty.get(now.id) ?? now.qty);
          const next = toQty(current + qty);
          if (current + qty > next) toast("O máximo por item é 99.", { error: true });
          pendingQty.set(now.id, next);
          saveQty(now.id);
        },
      },
    });
    return false;
  }
  if (Date.now() - (recentlyAdded.get(key) ?? 0) < 3000) return false; // toque duplo antes do banco mostrar o item
  const known = itemHistory(repo.state.items).get(nameKey(name));
  const price = typedPrice.trim() || (known?.price ? priceToInput(known.price) : "");
  let added = false;
  await run("add-item", async () => {
    await repo.addItem(listId, { name, qty, price, category });
    recentlyAdded.set(key, Date.now());
    lastAdd = { listId, name, text: rawText, price: typedPrice, at: Date.now() }; // name para conferir, text para devolver
    added = true;
  });
  return added;
}

async function addItem(form) {
  const listId = currentRoute().id;
  const text = form.elements.name.value;
  if (!text.trim()) {
    toast("Escreva o nome do item.", { error: true });
    form.elements.name.focus();
    return;
  }
  if (!(await addNamed(listId, text, form.elements.price.value, ui.draft.category))) return;
  ui.draft = { ...ui.draft, name: "", price: "", categoryChosen: false, suggestedPrice: 0 };
  if (ui.searchText) {
    ui.searchText = ""; // senão o item novo pode ficar escondido pela busca
    render();
  }
  const fresh = view.querySelector('[data-form="add-item"]') ?? form;
  fresh.elements.name.value = "";
  fresh.elements.price.value = "";
  updateSuggestion(fresh);
  fresh.elements.name.focus();
}

/** Ao digitar um item já comprado antes: escolhe a categoria e mostra o último preço como sugestão. */
function updateSuggestion(form) {
  const known = itemHistory(repo.state.items).get(nameKey(splitQuantity(form.elements.name.value).name));
  ui.draft.suggestedPrice = known?.price || 0;
  if (known && !ui.draft.categoryChosen) selectCategory(known.category);
  const price = form.elements.price;
  price.placeholder = ui.draft.suggestedPrice ? priceToInput(ui.draft.suggestedPrice) : "0,00";
  let hint = form.querySelector(".hint");
  if (ui.draft.suggestedPrice) {
    if (!hint) {
      hint = document.createElement("p");
      hint.className = "hint";
      form.querySelector(".add-row").after(hint);
    }
    hint.textContent = suggestionText(ui.draft.suggestedPrice);
  } else hint?.remove();
}

// ---------- Janelas: nova lista, mercado, importar ----------

function fillStoreOptions(datalist) {
  datalist.innerHTML = distinctStores(repo.state.lists).map((s) => `<option value="${esc(s)}"></option>`).join("");
}

function openNewListDialog() {
  const dialog = document.getElementById("new-list-dialog");
  const form = dialog.querySelector("form");
  form.reset();
  form.elements.name.value = `Mercado de ${monthLabel(currentMonth()).split(" ")[0].toLowerCase()}`;
  form.elements.month.value = currentMonth();
  fillStoreOptions(dialog.querySelector("datalist"));
  const lists = [...repo.state.lists].sort((a, b) => b.month.localeCompare(a.month) || b.created_at - a.created_at);
  form.elements.copyFrom.innerHTML =
    `<option value="">Começar vazia</option>` +
    lists
      .map((l) => {
        const count = itemsOfList(repo.state.items, l.id).length;
        return `<option value="${esc(l.id)}">Copiar ${count === 1 ? "1 item" : `${count} itens`} de “${esc(l.name)}”</option>`;
      })
      .join("");
  if (lists.length) form.elements.copyFrom.value = lists[0].id;
  form.elements.copyFrom.closest("label").hidden = !lists.length;
  dialog.showModal();
}

function openStoreDialog() {
  const list = repo.getList(currentRoute().id);
  if (!list) return;
  const dialog = document.getElementById("store-dialog");
  dialog.dataset.listId = list.id; // guarda a lista: o "voltar" do navegador não troca o alvo
  dialog.querySelector("form").elements.store.value = list.store || "";
  fillStoreOptions(dialog.querySelector("datalist"));
  dialog.showModal();
}

function openClosingDialog() {
  const list = repo.getList(currentRoute().id);
  if (!list) return;
  const dialog = document.getElementById("closing-dialog");
  dialog.dataset.listId = list.id; // guarda a lista: o "voltar" do navegador não troca o alvo
  const form = dialog.querySelector("form");
  const paid = paidOf(list);
  form.elements.paid.value = paid === null ? "" : priceToInput(paid) || "0,00";
  form.elements.note.value = list.note || "";
  form.elements.paid.removeAttribute("aria-invalid");
  dialog.querySelector("#cl-error").hidden = true;
  dialog.showModal();
}

function bindDialogs() {
  for (const dialog of document.querySelectorAll("dialog")) {
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close(); // toque fora fecha
    });
    for (const btn of dialog.querySelectorAll("[data-close]")) btn.addEventListener("click", () => dialog.close());
  }

  document.querySelector("#new-list-dialog form").addEventListener("submit", (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    run("create-list", async () => {
      const id = await repo.createList(
        { name: form.elements.name.value, month: form.elements.month.value, store: form.elements.store.value },
        form.elements.copyFrom.value,
      );
      await repo.waitForList(id);
      form.closest("dialog").close();
      go(listHash(id), render);
    });
  });

  document.querySelector("#closing-dialog form").addEventListener("submit", (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const dialog = form.closest("dialog");
    const error = dialog.querySelector("#cl-error");
    const input = { paid: form.elements.paid.value, note: form.elements.note.value };
    try {
      buildClosing(input); // confere antes: o aviso fica dentro da janela (o toast ficaria atrás dela)
    } catch (problem) {
      error.textContent = problem.message;
      error.hidden = false;
      form.elements.paid.setAttribute("aria-invalid", "true");
      form.elements.paid.focus();
      return;
    }
    run("closing", async () => {
      await repo.updateListClosing(dialog.dataset.listId, input);
      dialog.close();
      toast("Fechamento salvo");
    });
  });

  document.querySelector("#store-dialog form").addEventListener("submit", (event) => {
    event.preventDefault();
    const dialog = event.currentTarget.closest("dialog");
    run("store", async () => {
      await repo.updateListStore(dialog.dataset.listId, event.currentTarget.elements.store.value);
      dialog.close();
    });
  });
}

async function importFile(input) {
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  await run("import", async () => {
    if (file.size > 2_000_000) throw Object.assign(new Error("Arquivo grande demais."), { name: "ValidationError" });
    let json;
    try {
      json = JSON.parse(await file.text());
    } catch {
      throw Object.assign(new Error("Esse arquivo não é um backup válido."), { name: "ValidationError" });
    }
    const result = await repo.importBackup(json);
    toast(`${result.items} itens importados${result.skipped ? ` (${result.skipped} ignorados por estarem incompletos)` : ""}`);
  });
}

// ---------- Eventos ----------

function bindEvents() {
  view.addEventListener("click", (event) => {
    const el = event.target.closest("[data-action]");
    if (el && !el.disabled) actions[el.dataset.action]?.(el);
  });

  view.addEventListener("submit", (event) => {
    if (event.target.dataset.form !== "add-item") return;
    event.preventDefault();
    addItem(event.target);
  });

  view.addEventListener("input", (event) => {
    const el = event.target;
    const id = el.closest("[data-id]")?.dataset.id;
    if (el.hasAttribute("data-price") && id) prices.typing(id, el.value);
    else if (el.id === "add-name") {
      ui.draft.name = el.value;
      updateSuggestion(el.form);
    } else if (el.id === "add-price") ui.draft.price = el.value;
    else if (el.id === "search") {
      ui.searchText = Array.from(el.value).slice(0, SEARCH_MAX).join("");
      refreshSearchResults(); // troca só a lista: o campo não é recriado, então o teclado do celular não se perde
    }
  });

  view.addEventListener("change", (event) => {
    if (event.target.matches('[data-action-change="import-file"]')) importFile(event.target);
  });

  view.addEventListener("focusout", (event) => {
    const el = event.target;
    const id = el.closest?.("[data-id]")?.dataset.id;
    if (el.hasAttribute?.("data-price") && id) {
      const item = repo.state.items.find((i) => i.id === id);
      if (item && el.value !== priceToInput(item.price)) prices.commit(id, el.value);
    }
  });

  view.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && (event.target.hasAttribute("data-price") || event.target.id === "search")) event.target.blur();
  });

  document.addEventListener("keydown", (event) => {
    if (ui.authed !== false || !repo || document.querySelector("dialog[open]")) return;
    if (/^\d$/.test(event.key)) pressPin(event.key);
    else if (event.key === "Backspace") actions["pin-erase"]();
  });

  window.addEventListener("hashchange", () => {
    for (const dialog of document.querySelectorAll("dialog[open]")) dialog.close();
    hideActionToast();
    ui.draft = { name: "", price: "", category: DEFAULT_CATEGORY, categoryChosen: false, suggestedPrice: 0 }; // rascunho é de uma lista só
    clearTimeout(undoBag.timer);
    undoBag = { items: [], timer: null };
    ui.filter = "all";
    ui.searchText = "";
    render();
    window.scrollTo(0, 0);
  });

  // Celular bloqueado ou app trocado: grava na hora o preço que estava esperando.
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && flushPending());
  window.addEventListener("pagehide", flushPending);

  const updateOnline = () => (offlineBanner.hidden = navigator.onLine);
  window.addEventListener("online", updateOnline);
  window.addEventListener("offline", updateOnline);
  updateOnline();
}

// ---------- Início ----------

async function pickBackend() {
  if ((CONFIG.mode === "auto" || CONFIG.mode === "claude") && isInsideClaude()) {
    const { createClaudeBackend } = await import("./backend-claude.js");
    return createClaudeBackend();
  }
  const wantsLocal = CONFIG.mode === "local" || (CONFIG.mode === "auto" && !isFirebaseConfigured());
  if (wantsLocal) {
    if (!isLocalhost()) return null; // modo de teste nunca vai para o ar
    const { createLocalBackend } = await import("./backend-local.js");
    return createLocalBackend();
  }
  if (isFirebaseConfigured()) {
    const { createFirebaseBackend } = await import("./backend-firebase.js");
    return createFirebaseBackend();
  }
  return null;
}

function startLoadTimer() {
  clearTimeout(loadTimer);
  ui.slowLoad = false;
  loadTimer = setTimeout(() => {
    if (repo && !repo.state.ready) {
      ui.slowLoad = true;
      render();
    }
  }, LOAD_TIMEOUT);
}

async function boot() {
  bindEvents();
  render();
  const backend = await pickBackend();
  ui.booting = false;
  if (!backend) return render();
  repo = createRepository(backend);
  bindDialogs();
  repo.subscribe(() => {
    if (repo.state.ready) clearTimeout(loadTimer);
    render();
  });
  repo.onWriteError((error) => {
    // O banco recusou: a tela volta a mostrar o que está realmente salvo.
    pendingBought.clear();
    // Quantidades que ainda vão ser gravadas (timer contando) continuam: só sai o que já foi enviado.
    for (const id of pendingQty.keys()) if (!qtyTimers.has(id)) pendingQty.delete(id);
    const route = currentRoute();
    const addedIsMissing =
      lastAdd && !itemsOfList(repo.state.items, lastAdd.listId).some((i) => nameKey(i.name) === nameKey(lastAdd.name));
    if (addedIsMissing && Date.now() - lastAdd.at < 15_000 && route.name === "list" && route.id === lastAdd.listId && !ui.draft.name) {
      ui.draft = { ...ui.draft, name: lastAdd.text, price: lastAdd.price };
      lastAdd = null;
      toast(`Não foi salvo: ${friendlyError(error)} O item voltou para o campo.`, { error: true });
      render();
      return;
    }
    toast(friendlyError(error), { error: true });
    render();
  });
  repo.auth.onAuth(async (user) => {
    ui.authed = Boolean(user);
    if (user) {
      startLoadTimer();
      repo.start();
    } else {
      repo.stop();
      ui.pinStep = (await repo.auth.needsPin().catch(() => false)) ? "create" : "unlock";
    }
    render();
  });
  render();

  const canUseServiceWorker = "serviceWorker" in navigator && location.protocol === "https:" && !isInsideClaude();
  if (canUseServiceWorker) navigator.serviceWorker.register("sw.js").catch(() => {});
}

boot().catch((error) => {
  console.error(error);
  ui.booting = false;
  view.innerHTML = renderMessage("Não foi possível abrir o app", friendlyError(error), `<button type="button" class="btn" data-action="reload">Tentar de novo</button>`);
});
