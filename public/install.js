// Shared by standalone storefront documents and the signed-in router.
(() => {
  if (!window.isSecureContext || window.top !== window.self) return;
  const render = () => window.dispatchEvent(new Event("lotwise:install"));
  window.addEventListener("beforeinstallprompt", (event) => {
    if (location.pathname !== "/install") return;
    event.preventDefault();
    window.lotwisePrompt = event;
    render();
  });
  window.addEventListener("appinstalled", () => {
    window.lotwisePrompt = null;
    window.lotwiseInstalled = true;
    render();
  });
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker
    .register("/store-sw.js", { updateViaCache: "none" })
    .then((registration) => {
      // Refresh the worker on returning to an installed app. Never refresh a live form.
      let next = Date.now() + 3600000;
      document.addEventListener("visibilitychange", () => {
        if (!document.hidden && Date.now() >= next) {
          next = Date.now() + 3600000;
          registration.update().catch(() => {});
        }
      });
    })
    .catch(() => {
      /* Online use remains available without service workers. */
    });
})();
