/// Registers the static-asset service worker in production, so the app opens with no internet.
/// API responses are never cached here; the encoded sheet is kept on the device by lib/draftStore.ts.
///
/// Updates: a new version installs in the background and then WAITS. The page is told (onUpdateAvailable) so it can
/// offer a Refresh button; only when that is pressed does the new version take over and the page reload. Nothing is
/// swapped under a person who is in the middle of typing.

let waiting: ServiceWorker | null = null;
const listeners = new Set<() => void>();
const CHECK_EVERY_MS = 15 * 60 * 1000;

function announce(worker: ServiceWorker) {
  waiting = worker;
  listeners.forEach((l) => l());
}

/** Calls back when a newer version is ready (immediately, if it already is). Returns an unsubscribe function. */
export function onUpdateAvailable(cb: () => void): () => void {
  listeners.add(cb);
  if (waiting) cb();
  return () => { listeners.delete(cb); };
}

/** Switches to the waiting version and reloads once it has taken over. Anything typed is kept on the device. */
export function applyUpdate() {
  if (!waiting) return window.location.reload();
  navigator.serviceWorker.addEventListener("controllerchange", () => window.location.reload(), { once: true });
  waiting.postMessage({ type: "SKIP_WAITING" });
}

export function registerServiceWorker() {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").then((reg) => {
      // A new worker is only an "update" when an older one is already running this page.
      const watch = (w: ServiceWorker | null) => {
        if (!w) return;
        w.addEventListener("statechange", () => {
          if (w.state === "installed" && navigator.serviceWorker.controller) announce(w);
        });
      };
      if (reg.waiting && navigator.serviceWorker.controller) announce(reg.waiting);
      reg.addEventListener("updatefound", () => watch(reg.installing));

      // The browser only checks when a page loads. A sheet left open all day also checks now and then, and when the tab comes back.
      const check = () => { reg.update().catch(() => undefined); };
      setInterval(check, CHECK_EVERY_MS);
      document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") check(); });
    }).catch(() => {
      // Offline support is an enhancement; never surface a failure.
    });
  });
}
