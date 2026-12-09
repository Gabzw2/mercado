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
      const push = () => lists && items && onData({ lists, items });
      const rows = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const stopLists = onSnapshot(collection(db, LISTS), (s) => ((lists = rows(s)), push()), onError);
      const stopItems = onSnapshot(collection(db, ITEMS), (s) => ((items = rows(s)), push()), onError);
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
