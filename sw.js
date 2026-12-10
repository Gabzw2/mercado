// Service worker: deixa o app abrir sem internet quando publicado num site próprio
// (os dados ficam no cache do Firestore). Dentro do Claude ele não é usado.
// Arquivos do app: busca primeiro na rede (versão nova na hora) e usa o cache se a rede
// falhar ou demorar. Biblioteca do Firebase (gstatic): guardada no cache para abrir sem sinal.
// Ao mudar qualquer arquivo do app, aumente a versão para os celulares baixarem a nova.

const VERSION = "v7";
const CACHE = `mercado-${VERSION}`;
const APP_FILES = [
  "./",
  "index.html",
  "css/style.css",
  "manifest.webmanifest",
  "icons/icon.svg",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "js/app.js",
  "js/backend-claude.js",
  "js/backend-firebase.js",
  "js/backend-local.js",
  "js/categories.js",
  "js/collections.js",
  "js/config.js",
  "js/format.js",
  "js/icons.js",
  "js/pin-lock.js",
  "js/price-saver.js",
  "js/records.js",
  "js/repository.js",
  "js/router.js",
  "js/stats.js",
  "js/ui.js",
  "js/views/compare.js",
  "js/views/home.js",
  "js/views/list.js",
  "js/views/parts.js",
  "js/views/pin.js",
  "js/views/stores.js",
];
// Os 3 arquivos da biblioteca do Firebase usados em js/backend-firebase.js (mesma versão de lá).
const FIREBASE_SDK = "https://www.gstatic.com/firebasejs/13.4.0/";
const SDK_FILES = ["firebase-app.js", "firebase-auth.js", "firebase-firestore.js"].map((f) => FIREBASE_SDK + f);
const SDK_CACHE = "mercado-sdk-13.4.0"; // muda só quando a versão do Firebase mudar
const NETWORK_WAIT = 3000; // sinal fraco no mercado: depois disso usa o cache

const APP_PATHS = new Set(APP_FILES.map((f) => new URL(f, self.registration.scope).pathname));

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      // cache: "reload" pega a versão do servidor, não a cópia velha do navegador.
      const cache = await caches.open(CACHE);
      await cache.addAll(APP_FILES.map((f) => new Request(f, { cache: "reload" })));
      // A biblioteca do Firebase é guardada se der; se falhar, é guardada no primeiro uso.
      const sdk = await caches.open(SDK_CACHE);
      await Promise.all(
        SDK_FILES.map(async (url) => {
          if (await sdk.match(url)) return;
          const response = await fetch(url, { mode: "cors" }).catch(() => null);
          if (response?.ok) await sdk.put(url, response);
        }),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("mercado-") && k !== CACHE && k !== SDK_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.href.startsWith(FIREBASE_SDK)) return event.respondWith(fromSdkCache(event));
  if (url.origin === self.location.origin && APP_PATHS.has(url.pathname)) return event.respondWith(networkFirst(event, url));
  // Qualquer outra coisa (dados do Firebase, fontes, outros arquivos) vai direto para a rede.
});

/** Biblioteca do Firebase: o arquivo de uma versão nunca muda, então o cache vem primeiro. */
async function fromSdkCache(event) {
  const cache = await caches.open(SDK_CACHE);
  const cached = await cache.match(event.request.url);
  if (cached) return cached;
  const response = await fetch(event.request);
  if (response.ok) event.waitUntil(cache.put(event.request.url, response.clone()));
  return response;
}

/** Arquivos do app: rede primeiro, com prazo curto; sem rede (ou rede lenta) usa o cache. */
async function networkFirst(event, url) {
  const cache = await caches.open(CACHE);
  const fromNetwork = fetch(event.request, { cache: "no-cache" }).then((response) => {
    if (response.ok) event.waitUntil(cache.put(url.pathname, response.clone()));
    return response;
  });
  event.waitUntil(fromNetwork.catch(() => {}));
  const cached = await cache.match(url.pathname);
  if (!cached) return fromNetwork;
  const timeout = new Promise((resolve) => setTimeout(() => resolve(cached), NETWORK_WAIT));
  return Promise.race([fromNetwork.catch(() => cached), timeout]);
}
