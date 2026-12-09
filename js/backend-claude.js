// Backend usado quando o app roda como página publicada no Claude: guarda listas e itens no
// banco compartilhado da própria página (capacidade "db"). Quem pode ler e gravar é decidido
// pelo compartilhamento da página no Claude; o PIN é uma trava extra em cada aparelho.

import { ITEMS, LISTS } from "./collections.js";
import { createPinLock } from "./pin-lock.js";

const PIN_DOC = "config/pin";

export async function createClaudeBackend() {
  const db = await window.claude.use("db");
  if (!db) throw Object.assign(new Error("Banco da página indisponível. Entre na sua conta do Claude."), { code: "db/unavailable" });

  const writeErrors = new Set();
  let queue = Promise.resolve();

  /** Uma gravação por vez (regra do banco da página), com uma nova tentativa se falhar por instabilidade. */
  async function apply(op) {
    const ref = db.collection(op.collection).doc(op.id);
    const run = () => (op.type === "set" ? ref.set(op.data) : op.type === "update" ? ref.update(op.data) : ref.delete());
    try {
      await run();
    } catch (error) {
      if (error?.code !== "unavailable") throw error;
      await new Promise((r) => setTimeout(r, 400 + Math.random() * 600));
      await run();
    }
  }

  const auth = createPinLock({
    storageKey: "mercado-do-mes:pin-ok",
    loadRecord: async () => {
      const snap = await db.doc(PIN_DOC).get();
      const data = snap.exists ? snap.data() : null;
      return data && typeof data.hash === "string" && typeof data.salt === "string" ? data : null;
    },
    saveRecord: (record) => db.doc(PIN_DOC).set(record),
  });

  return {
    auth,
    newId: () => crypto.randomUUID().replace(/-/g, ""),
    onWriteError: (cb) => writeErrors.add(cb),

    write(ops) {
      for (const op of ops) {
        queue = queue
          .then(() => apply(op))
          .catch((error) => writeErrors.forEach((cb) => cb(error)));
      }
      return Promise.resolve();
    },

    listen(onData, onError) {
      let lists = null;
      let items = null;
      const push = () => lists && items && onData({ lists, items });
      const rows = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const stopLists = db.collection(LISTS).onSnapshot((s) => ((lists = rows(s)), push()), onError);
      const stopItems = db.collection(ITEMS).onSnapshot((s) => ((items = rows(s)), push()), onError);
      return () => {
        stopLists();
        stopItems();
      };
    },
  };
}
