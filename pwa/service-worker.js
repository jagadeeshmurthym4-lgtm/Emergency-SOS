/* global self, caches, fetch, URL, Response */
const CACHE_PREFIX = "emergency-sos-shell-";
const CACHE_NAME = "__CACHE_NAME__";
const PRECACHE_URLS = "__PRECACHE_URLS__";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(
      PRECACHE_URLS.map((path) => new URL(path, self.registration.scope).href),
    )),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys
        .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
        .map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const requestUrl = new URL(request.url);
  if (requestUrl.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const cache = await caches.open(CACHE_NAME);
        const appShell = new URL("index.html", self.registration.scope).href;
        const offlinePage = new URL("offline.html", self.registration.scope).href;
        return (await cache.match(request, { ignoreSearch: true, ignoreVary: true }))
          ?? (await cache.match(appShell, { ignoreVary: true }))
          ?? (await cache.match(offlinePage, { ignoreVary: true }))
          ?? Response.error();
      }),
    );
    return;
  }

  event.respondWith(
    caches.open(CACHE_NAME).then((cache) => cache.match(request, { ignoreVary: true }).then(
      (cachedResponse) => cachedResponse ?? fetch(request),
    )),
  );
});
