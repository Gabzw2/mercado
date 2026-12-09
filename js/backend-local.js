// Backend de teste: guarda tudo no localStorage deste navegador, sem PIN e sem sincronizar.
// Só é usado em localhost (veja js/config.js).

import { ITEMS, LISTS } from "./collections.js";

const KEY = "mercado-do-mes:local-db";

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return { [LISTS]: raw[LISTS] ?? {}, [ITEMS]: raw[ITEMS] ?? {} };
  } catch {
    return { [LISTS]: {}, [ITEMS]: {} };
  }
}

export function createLocalBackend() {
  let db = load();
  const listeners = new Set();
  const writeErrors = new Set();

  const snapshot = () => {
    const rows = (col) => Object.entries(db[col]).map(([id, data]) => ({ id, ...data }));
    return { lists: rows(LISTS), items: rows(ITEMS) };
  };
  const notify = () => {
    const snap = snapshot();
    listeners.forEach((fn) => fn(snap));
  };

  // Outra aba do mesmo navegador mudou os dados.
  window.addEventListener("storage", (event) => {
    if (event.key !== KEY) return;
    db = load();
    notify();
  });

  return {
    newId: () => crypto.randomUUID().replace(/-/g, ""),
    onWriteError: (cb) => writeErrors.add(cb),

    write(ops) {
      const next = structuredClone(db);
      for (const op of ops) {
        const col = next[op.collection];
        if (op.type === "set") col[op.id] = op.data;
        else if (op.type === "update" && col[op.id]) col[op.id] = { ...col[op.id], ...op.data };
        else if (op.type === "delete") delete col[op.id];
      }
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch (error) {
        writeErrors.forEach((cb) => cb(error));
        return Promise.resolve();
      }
      db = next;
      notify();
      return Promise.resolve();
    },

    listen(onData) {
      listeners.add(onData);
      queueMicrotask(() => onData(snapshot()));
      return () => listeners.delete(onData);
    },

    auth: {
      onAuth(cb) {
        queueMicrotask(() => cb({ uid: "local" }));
        return () => {};
      },
      needsPin: async () => false,
      createPin: async () => {},
      signIn: async () => {},
      signOut: async () => {},
    },
  };
}
