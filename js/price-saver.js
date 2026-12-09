// Salva os preços digitados nas linhas da lista sem perder nenhuma edição:
// - espera a pessoa parar de digitar (delay) antes de gravar;
// - se uma gravação do mesmo item ainda estiver em andamento, guarda o último valor e grava
//   em seguida (nunca descarta);
// - flushAll() grava tudo na hora (usado ao sair da página ou bloquear o celular).

import { readPrice } from "./format.js";

export function createPriceSaver({ save, onInvalid, onError, delay = 700 }) {
  const pending = new Map(); // id -> texto ainda não gravado
  const timers = new Map();
  const running = new Set();

  async function send(id) {
    clearTimeout(timers.get(id));
    timers.delete(id);
    if (running.has(id) || !pending.has(id)) return;
    const text = pending.get(id);
    pending.delete(id);
    running.add(id);
    try {
      await save(id, text);
    } catch (error) {
      onError(error, id);
    } finally {
      running.delete(id);
      if (pending.has(id)) send(id);
    }
  }

  return {
    /** Enquanto digita: só agenda se o texto já for um preço válido (ex.: "12," ainda não é). */
    typing(id, text) {
      clearTimeout(timers.get(id));
      if (!readPrice(text).ok) {
        pending.delete(id);
        return;
      }
      pending.set(id, text);
      timers.set(id, setTimeout(() => send(id), delay));
    },

    /** Ao sair do campo: grava na hora ou avisa que o valor é inválido. */
    commit(id, text) {
      const result = readPrice(text);
      if (!result.ok) {
        pending.delete(id);
        clearTimeout(timers.get(id));
        onInvalid(result.message, id);
        return;
      }
      pending.set(id, text);
      send(id);
    },

    cancel(id) {
      clearTimeout(timers.get(id));
      timers.delete(id);
      pending.delete(id);
    },

    flushAll() {
      for (const id of [...pending.keys()]) send(id);
    },
  };
}
