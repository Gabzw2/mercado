// Trava de PIN usada quando o app roda dentro do Claude. É uma TRAVA DE TELA: quem pode ver
// e mudar os dados é decidido pelo compartilhamento da página no Claude (regra do banco),
// e o PIN impede que alguém que pegue o celular destravado mexa na lista.
// Guarda só um hash lento do PIN (PBKDF2 com sal), nunca o PIN. Só o dono da página pode criar
// ou trocar o PIN (regra "config" com write: owner, declarada na publicação).

const MAX_TRIES = 5;
const WAIT_MS = 30_000;

const KDF = "pbkdf2-sha256-210000";
const hex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** Hash lento (PBKDF2, 210 mil rodadas) para dificultar testar os 10 mil PINs. Registros antigos usam SHA-256. */
async function hashPin(pin, salt, kdf) {
  const enc = new TextEncoder();
  if (kdf !== KDF) return hex(await crypto.subtle.digest("SHA-256", enc.encode(`${salt}:${pin}`)));
  const key = await crypto.subtle.importKey("raw", enc.encode(pin), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", salt: enc.encode(salt), iterations: 210_000, hash: "SHA-256" }, key, 256));
}

/** Grava no aparelho sem nunca derrubar o login (modo privado ou memória cheia só esquecem). */
function remember(key, value) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    /* sem armazenamento: o PIN será pedido de novo na próxima visita */
  }
}

function storage() {
  try {
    return window.localStorage;
  } catch {
    return null; // navegador sem armazenamento: pede o PIN a cada visita
  }
}

/**
 * loadRecord(): Promise<{ salt, hash } | null>   saveRecord(record): Promise
 * O desbloqueio fica lembrado neste aparelho até alguém tocar em "Sair".
 */
export function createPinLock({ loadRecord, saveRecord, storageKey }) {
  const callbacks = new Set();
  let user = null;
  const triesKey = `${storageKey}:tentativas`;
  const readTries = () => {
    try {
      return JSON.parse(storage()?.getItem(triesKey) ?? "null") ?? { count: 0, until: 0 };
    } catch {
      return { count: 0, until: 0 };
    }
  };
  const writeTries = (value) => remember(triesKey, JSON.stringify(value));

  const notify = () => callbacks.forEach((cb) => cb(user));

  async function check() {
    const record = await loadRecord();
    const remembered = storage()?.getItem(storageKey);
    user = record && remembered === record.hash ? { uid: "familia" } : null;
    notify();
  }

  return {
    onAuth(cb) {
      callbacks.add(cb);
      check().catch(() => cb(null));
      return () => callbacks.delete(cb);
    },

    async needsPin() {
      return !(await loadRecord());
    },

    async createPin(pin) {
      if (await loadRecord()) throw Object.assign(new Error("O PIN já foi criado."), { code: "pin/exists" });
      const salt = crypto.randomUUID();
      const record = { salt, kdf: KDF, hash: await hashPin(pin, salt, KDF) };
      try {
        await saveRecord(record);
      } catch (error) {
        // Regra do banco: só o dono da página cria o PIN.
        throw Object.assign(new Error(), { code: error?.code === "invalid_argument" ? "pin/owner-only" : error?.code });
      }
      remember(storageKey, record.hash);
      user = { uid: "familia" };
      notify();
    },

    async signIn(pin) {
      const tries = readTries(); // guardado no aparelho: recarregar a página não zera
      if (Date.now() < tries.until) throw Object.assign(new Error(), { code: "auth/too-many-requests" });
      const record = await loadRecord();
      if (!record) throw Object.assign(new Error(), { code: "pin/missing" });
      if ((await hashPin(pin, record.salt, record.kdf)) !== record.hash) {
        const count = tries.count + 1;
        writeTries(count >= MAX_TRIES ? { count: 0, until: Date.now() + WAIT_MS } : { count, until: 0 });
        throw Object.assign(new Error(), { code: "auth/invalid-credential" });
      }
      writeTries({ count: 0, until: 0 });
      remember(storageKey, record.hash);
      user = { uid: "familia" };
      notify();
    },

    async signOut() {
      remember(storageKey, null);
      user = null;
      notify();
    },
  };
}
