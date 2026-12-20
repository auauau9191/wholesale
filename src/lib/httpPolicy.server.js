// Keep credentials, account recovery links and field records out of caches,
// downstream referrers and search results. Framing rules concern who may
// embed our documents. They do not change which supplier films we can play.
const common = {
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "frame-ancestors 'self'; base-uri 'self'; object-src 'none'",
  "Permissions-Policy": "camera=(self), microphone=(self), geolocation=()",
};
const internal = {
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
};

// Field assets are served directly. Only the explicitly listed shell files
// may be cached by the offline service worker.
export function fieldAssetHeaders() {
  const entries = Object.entries({ ...common, ...internal });
  return "/*\n" + entries.map(([name, value]) => "  " + name + ": " + value).join("\n") + "\n";
}

function addVary(headers, name) {
  const vary = (headers.get("Vary") || "")
    .toLowerCase()
    .split(",")
    .map((value) => value.trim());
  if (!vary.includes("*") && !vary.includes(name.toLowerCase())) headers.append("Vary", name);
}

export function responsePolicy(request, response, { field = false, preview = false } = {}) {
  if (response.webSocket) return response;
  const url = new URL(request.url);
  const ordinaryRead =
    ["GET", "HEAD"].includes(request.method) &&
    response.ok &&
    !request.headers.has("Authorization") &&
    !request.headers.has("Cookie") &&
    !response.headers.has("Set-Cookie") &&
    !url.search;
  const page = ordinaryRead && !field && !preview && ["/", "/join", "/join/"].includes(url.pathname);
  const publicConfig = ordinaryRead && !field && url.pathname === "/api/public-config";

  // Preserve response streaming, status and any existing cookie or Vary fields.
  const result = new Response(response.body, response);
  const headers = result.headers;
  for (const [name, value] of Object.entries(common)) {
    if (!headers.has(name)) headers.set(name, value);
  }
  if (page) {
    if (!headers.has("Referrer-Policy")) headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  } else {
    for (const [name, value] of Object.entries(internal)) headers.set(name, value);
  }
  if (!page && !publicConfig) headers.set("Cache-Control", "private, no-store");
  if (!field && ["/", "/join", "/join/", "/api/public-config"].includes(url.pathname)) {
    addVary(headers, "Cookie");
  }
  addVary(headers, "Authorization");
  return result;
}
