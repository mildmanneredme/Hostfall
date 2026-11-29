/* Hostfall service worker. The build (see vite.config.ts) fills in PRECACHE and VERSION. */
const VERSION = '__VERSION__';
const CACHE = `hostfall-${VERSION}`;
const PRECACHE = __PRECACHE__;

self.addEventListener('install', (event) => {
  // Precache the whole game so it launches offline. A new version waits until the page asks it
  // to take over (the "update ready" prompt), so a match is never swapped out underneath.
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE.map((u) => new Request(u, { cache: 'reload' })))),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k.startsWith('hostfall-') && k !== CACHE).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') void self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    caches
      .match(request, {
        ignoreSearch: request.mode === 'navigate',
        // Module scripts send Origin, so a host that varies on it would miss the entries stored without
        // one. Everything precached is content-hashed or the shell, so ignoring Vary is safe.
        ignoreVary: true,
      })
      .then(
        (hit) =>
          hit ||
          fetch(request).then((response) => {
            // Anything fetched later (a lazy chunk, a model) is kept for the next offline start.
            if (response.ok && response.type === 'basic') {
              const copy = response.clone();
              void caches.open(CACHE).then((cache) => cache.put(request, copy));
            }
            return response;
          }),
      ),
  );
});
