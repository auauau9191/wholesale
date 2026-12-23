import assert from "node:assert/strict";

export function privateHeaders(headers) {
  assert.equal(headers.get("referrer-policy"), "no-referrer");
  assert.match(headers.get("x-robots-tag") || "", /noindex/);
  assert.equal(headers.get("x-content-type-options"), "nosniff");
  assert.match(headers.get("content-security-policy") || "", /frame-ancestors 'self'/);
}

export async function checkPrivacy(origin, path, status, options = {}) {
  assert.equal(new URL(origin).hostname, "127.0.0.1");
  const response = await fetch(origin + path, { redirect: "manual", ...options });
  assert.equal(response.status, status, path);
  privateHeaders(response.headers);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.match(response.headers.get("vary"), /authorization/i);
  await response.arrayBuffer();
  return response.headers;
}

export async function fieldPrivacy(origin) {
  const shell = await fetch(origin + "/");
  assert.equal(shell.status, 200);
  privateHeaders(shell.headers);
  assert.match(shell.headers.get("permissions-policy") || "", /camera=\(self\)/);
  await shell.arrayBuffer();
  const script = await fetch(origin + "/sw.js");
  assert.equal(script.status, 200);
  const body = await script.text();
  assert.doesNotMatch(body, /\/_headers|\/api\//);
  assert.match(body, /\/assets\//);
  await checkPrivacy(origin, "/api/config", 200);
  await checkPrivacy(origin, "/api/visits", 401);
  console.log("PASS field shell, offline manifest and private response headers");
}

export async function storefrontPrivacy(origin, preview) {
  const config = await fetch(origin + "/api/public-config");
  assert.equal(config.status, 200);
  assert.match(config.headers.get("cache-control"), /public, max-age=300/);
  const publicSettings = await config.json();
  assert.equal(publicSettings.requests, false);
  assert.equal(publicSettings.draftTerms, false);
  for (const path of ["/support", "/terms", "/delete-account", "/privacy"]) {
    const response = await fetch(origin + path);
    assert.equal(response.status, 200);
    assert.doesNotMatch(
      await response.text(),
      /I want Lotwise to delete|Send request|Final business terms are pending approval|href="\/terms"/,
    );
  }
  await checkPrivacy(origin, "/login", 200);
  await checkPrivacy(origin, "/reset-password?code=fixture", 200);
  const redirect = await checkPrivacy(origin, "/member-preview", 307);
  assert.equal(redirect.get("location"), "/member-preview?view=catalogue");
  await checkPrivacy(origin, "/member-preview?view=catalogue", 200);
  await checkPrivacy(origin, "/admin", 200);
  await checkPrivacy(origin, "/orders", 200);
  await checkPrivacy(origin, "/api/member-preview", preview ? 401 : 404);
  await checkPrivacy(origin, "/api/db", 401, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: '{"op":"me"}',
  });
  if (preview) {
    await checkPrivacy(origin, "/", 200);
    await checkPrivacy(origin, "/api/member-preview?section=orders", 200, {
      headers: { authorization: "Bearer local-test" },
    });
  } else {
    const home = await fetch(origin + "/");
    assert.equal(home.status, 200);
    assert.ok(!home.headers.has("x-robots-tag"));
    await home.arrayBuffer();
  }
  console.log("PASS public config, recovery, preview and private API response headers");
}
