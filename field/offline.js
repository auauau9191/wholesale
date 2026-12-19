const cacheName = "lotwise-field-" + "BUILD_ID";
const shell = ["SHELL_FILES"];
self.addEventListener("install", (event) =>
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(shell))),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith("lotwise-field-") && name !== cacheName) await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin || !shell.includes(url.pathname))
    return;
  event.respondWith(
    caches.open(cacheName).then(async (cache) => (await cache.match(url.pathname)) || fetch(event.request)),
  );
});
