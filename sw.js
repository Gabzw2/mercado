// Service worker: deixa o app abrir rápido e sem internet quando publicado num site próprio
// (os dados ficam no cache do Firestore). Dentro do Claude ele não é usado.
// Ao mudar qualquer arquivo do app, aumente a versão para os celulares baixarem a nova.

const VERSION = "v6";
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
const APP_PATHS = new Set(APP_FILES.map((f) => new URL(f, self.registration.scope).pathname));

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(APP_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("mercado-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Só os arquivos do app: responde do cache e atualiza em segundo plano.
// Qualquer outra coisa (Firebase, fontes, outros arquivos) vai direto para a rede.
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin || !APP_PATHS.has(url.pathname)) return;
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(url.pathname);
      const fresh = fetch(event.request)
        .then((response) => {
          if (response.ok) cache.put(url.pathname, response.clone());
          return response;
        })
        .catch(() => cached ?? Response.error());
      return cached ?? fresh;
    }),
  );
});
