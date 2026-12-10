// Backend do Firebase: Authentication (PIN da família) + Cloud Firestore (dados sincronizados).
// Os dados ficam em cache no aparelho, então o app abre e marca itens mesmo sem sinal dentro
// do mercado; quando a internet volta, o Firestore envia as mudanças sozinho.

import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import {
  clearIndexedDbPersistence,
  collection,
  doc,
  initializeFirestore,
  onSnapshot,
  persistentLocalCache,
  persistentMultipleTabManager,
  terminate,
  waitForPendingWrites,
  writeBatch,
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";
import { CONFIG } from "./config.js";
import { ITEMS, LISTS } from "./collections.js";

const BATCH_LIMIT = 450; // o Firestore aceita até 500 operações por lote

export function createFirebaseBackend() {
  const app = initializeApp(CONFIG.firebase);
  const firebaseAuth = getAuth(app);
  const db = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  });
  const writeErrors = new Set();

  return {
    newId: (name) => doc(collection(db, name)).id,
    onWriteError: (cb) => writeErrors.add(cb),

    // O Firestore aplica cada lote no cache na hora (a tela atualiza sozinha) e envia ao servidor
    // em segundo plano. Não esperamos o servidor: com sinal fraco a tela continuaria travada.
    write(ops) {
      for (let start = 0; start < ops.length; start += BATCH_LIMIT) {
        const batch = writeBatch(db);
        for (const op of ops.slice(start, start + BATCH_LIMIT)) {
          const ref = doc(db, op.collection, op.id);
          if (op.type === "set") batch.set(ref, op.data);
          else if (op.type === "update") batch.update(ref, op.data);
          else if (op.type === "delete") batch.delete(ref);
        }
        batch.commit().catch((error) => writeErrors.forEach((cb) => cb(error)));
      }
      return Promise.resolve();
    },

    listen(onData, onError) {
      let lists = null;
      let items = null;
      let listsSynced = false;
      let itemsSynced = false;
      // synced: os dados já vieram do servidor ao menos uma vez (e não só do cache do aparelho).
      const push = () => lists && items && onData({ lists, items, synced: listsSynced && itemsSynced });
      const rows = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const opts = { includeMetadataChanges: true };
      const stopLists = onSnapshot(collection(db, LISTS), opts, (s) => ((lists = rows(s)), (listsSynced ||= !s.metadata.fromCache), push()), onError);
      const stopItems = onSnapshot(collection(db, ITEMS), opts, (s) => ((items = rows(s)), (itemsSynced ||= !s.metadata.fromCache), push()), onError);
      return () => {
        stopLists();
        stopItems();
      };
    },

    auth: {
      onAuth: (cb) => onAuthStateChanged(firebaseAuth, cb),
      needsPin: async () => false, // a conta da família é criada no console do Firebase (README)
      createPin: async () => {
        throw new Error("Crie a conta da família no console do Firebase (README).");
      },
      signIn: (pin) => signInWithEmailAndPassword(firebaseAuth, CONFIG.familyEmail, `${CONFIG.pinPrefix}${pin}`),
      /** true se ainda há mudanças deste celular que não chegaram ao servidor (espera até 4 s). */
      async hasUnsentChanges() {
        if (navigator.onLine === false) return true;
        const timeout = new Promise((resolve) => setTimeout(() => resolve("tempo"), 4000));
        const result = await Promise.race([waitForPendingWrites(db).then(() => "ok"), timeout]).catch(() => "erro");
        return result !== "ok";
      },
      // Ao sair, apaga também a cópia dos dados guardada neste aparelho.
      async signOut() {
        await signOut(firebaseAuth);
        await terminate(db);
        await clearIndexedDbPersistence(db).catch(() => {});
        location.reload();
      },
    },
  };
}
