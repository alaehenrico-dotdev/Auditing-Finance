/* Service worker for production static assets (same approach as the Stocks Monitoring System).
 *
 * - The app shell and every built asset are precached at install (the list is injected by the build, see
 *   pwaPrecachePlugin in vite.config.ts), so the app opens with no internet.
 * - Navigations are network-first with the cached index.html as the offline fallback (client-side routed SPA).
 * - API requests always go to the live server and are never cached here. The encoded sheet is kept by the app
 *   itself in localStorage (lib/draftStore.ts), not by this worker.
 * - Only same-origin requests are handled. Every handler must resolve respondWith() to a real Response.
 */
const VERSION = "__SW_VERSION__";
const PRECACHE = self.__PRECACHE__ || [];
const STATIC_CACHE = `ala-eh-finance-static-${VERSION}`;

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(STATIC_CACHE).then((cache) => cache.addAll(PRECACHE)));
  // No skipWaiting here: a new version waits until the page asks for it (the "Update available" toast), so a person
  // who is typing is never switched to new code underneath them.
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("ala-eh-finance-static-") && k !== STATIC_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname === "/health") return; // always live

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => (await caches.match("/index.html", { cacheName: STATIC_CACHE, ignoreVary: true })) || Response.error()),
    );
    return;
  }

  event.respondWith(
    caches
      .match(request, { cacheName: STATIC_CACHE, ignoreVary: true })
      .then((hit) => hit || fetch(request))
      .catch(() => Response.error()),
  );
});
