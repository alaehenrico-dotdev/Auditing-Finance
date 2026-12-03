/// Registers the static-asset service worker in production, so the app opens with no internet.
/// API responses are never cached here; the encoded sheet is kept on the device by lib/draftStore.ts.
export function registerServiceWorker() {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // Offline support is an enhancement; never surface a failure.
    });
  });
}
