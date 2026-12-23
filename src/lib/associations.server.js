// Public platform identities only. Never claim a preview host by default.
const ios = "/.well-known/apple-app-site-association";
const play = "/.well-known/assetlinks.json";
const memberPaths = ["/orders", "/samples", "/updates", "/product"];

export function association(request, env = {}) {
  const url = new URL(request.url);
  if (![ios, play].includes(url.pathname)) return null;
  const missing = () => new Response(null, { status: 404 });
  if (
    !["GET", "HEAD"].includes(request.method) ||
    url.protocol !== "https:" ||
    url.port ||
    url.hostname !== env.LOTWISE_HOST ||
    url.search
  )
    return missing();
  let result;
  if (url.pathname === ios) {
    const team = env.LOTWISE_APPLE_TEAM_ID;
    if (typeof team !== "string" || !/^[A-Z0-9]{10}$/.test(team)) return missing();
    result = {
      applinks: { apps: [], details: [{ appID: team + ".au.lotwise.member", paths: memberPaths }] },
    };
  } else {
    const fingerprint = env.LOTWISE_ANDROID_SHA256;
    if (typeof fingerprint !== "string" || !/^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/i.test(fingerprint))
      return missing();
    result = [
      {
        relation: ["delegate_permission/common.handle_all_urls"],
        target: {
          namespace: "android_app",
          package_name: "au.lotwise.member",
          sha256_cert_fingerprints: [fingerprint.toUpperCase()],
        },
      },
    ];
  }
  return new Response(request.method === "HEAD" ? null : JSON.stringify(result), {
    headers: { "Content-Type": "application/json" },
  });
}
