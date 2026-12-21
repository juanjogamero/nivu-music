/* global self, caches, fetch, URL */
const CACHE_NAME = "nivu-v2";
const STATIC_ASSETS = [
  "/",
  "/nivu-logo.svg",
  "/nivu-logo.png",
  "/nivu-logo-192.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)),
        ),
      ),
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // Nunca interceptar el catálogo, YouTube ni otros orígenes.
  if (url.origin !== self.location.origin) return;
  // Páginas: red primero, para que cada despliegue nuevo se vea al instante;
  // la copia guardada solo sirve cuando no hay conexión.
  if (req.mode === "navigate") {
    event.respondWith(fetch(req).catch(() => caches.match("/")));
    return;
  }
  // Iconos: caché primero.
  if (STATIC_ASSETS.includes(url.pathname)) {
    event.respondWith(caches.match(req).then((hit) => hit ?? fetch(req)));
  }
});
