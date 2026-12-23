// This origin is separate from Field. Store no account pages, tokens or even request URLs.
self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || request.mode !== "navigate") return;
  const url = new URL(request.url);
  if (
    url.origin !== self.location.origin ||
    /^\/(api|_serverFn|\.well-known|assets)(\/|$)/.test(url.pathname)
  )
    return;
  event.respondWith(
    fetch(request).catch(
      () =>
        new Response(
          `<!doctype html><html lang="en-AU"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Connection lost · Lotwise</title>
    <style>body{margin:0;color:#15130f;background:#eef0f0;font:20px/1.45 Georgia,serif}
    header{padding:24px 6vw;background:#c6a06d;font-size:32px;border-bottom:2px solid}
    main{max-width:32rem;margin:10vh auto;padding:24px}h1{font-weight:400;line-height:1.08}
    a{color:#15130f;display:inline-block;background:#ffd400;padding:14px 28px;border:1px solid}</style></head>
    <body><header>Lotwise</header><main><h1>Connection lost</h1><p>Reconnect to check the latest stock, samples and orders. If a submission was interrupted, check its status before trying again.</p>
    <a href="">Try again</a></main></body></html>`,
          {
            status: 503,
            headers: {
              "Content-Type": "text/html; charset=utf-8",
              "Cache-Control": "no-store",
              "Content-Security-Policy":
                "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
              "Referrer-Policy": "no-referrer",
              "X-Robots-Tag": "noindex",
            },
          },
        ),
    ),
  );
});

self.addEventListener("notificationclick", (event) => {
  if (event.notification.tag !== "lotwise-updates") return;
  event.notification.close();
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window" });
      const url = new URL("/updates", self.location.origin).href;
      const feed = windows.find((tab) => tab.url === url);
      return feed ? feed.focus() : self.clients.openWindow(url);
    })(),
  );
});
