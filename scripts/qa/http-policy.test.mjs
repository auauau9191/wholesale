import { test } from "node:test";
import assert from "node:assert/strict";
import { fieldAssetHeaders, responsePolicy } from "../../src/lib/httpPolicy.server.js";
import { privateHeaders } from "./privacy.mjs";

function protect(path, { request, init, ...options } = {}) {
  return responsePolicy(
    new Request("https://example.test" + path, request),
    new Response("stream", init),
    options,
  );
}

test("sensitive responses and error pages stay private even when an upstream default allows caching", async () => {
  for (const [path, options] of [
    ["/", { preview: true }],
    ["/join?code=test"],
    ["/member-preview"],
    ["/api/db"],
    ["/admin"],
    ["/_serverFn/read"],
    ["/", { field: true }],
    ["/login"],
    ["/mfa"],
    ["/forgot-password"],
    ["/reset-password"],
    ["/register"],
    ["/", { request: { headers: { authorization: "Bearer demo" } } }],
    ["/join", { request: { headers: { cookie: "session=demo" } } }],
    ["/", { request: { method: "POST" } }],
    ["/api/public-config", { request: { headers: { authorization: "Bearer demo" } } }],
    ["/", { init: { status: 503 } }],
    ["/", { init: { headers: { "set-cookie": "test=demo" } } }],
  ]) {
    const init = {
      ...options?.init,
      headers: { "cache-control": "public", vary: "Accept-Encoding", ...options?.init?.headers },
    };
    const reply = protect(path, { ...options, init });
    assert.equal(reply.status, init.status ?? 200);
    assert.equal(reply.headers.get("cache-control"), "private, no-store");
    privateHeaders(reply.headers);
    assert.match(reply.headers.get("vary"), /Accept-Encoding/);
    assert.match(reply.headers.get("vary"), /Authorization/);
    if (init.headers["set-cookie"]) assert.equal(reply.headers.get("set-cookie"), "test=demo");
    assert.equal(await reply.text(), "stream");
  }
});

test("ordinary public pages preserve indexing policy and public config retains its short cache", () => {
  for (const path of ["/", "/join", "/join/"]) {
    const reply = protect(path);
    assert.equal(reply.headers.get("x-robots-tag"), null);
    assert.equal(reply.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
  }
  const config = protect("/api/public-config", {
    init: { headers: { "cache-control": "public, max-age=300" } },
  });
  assert.equal(config.headers.get("cache-control"), "public, max-age=300");
  assert.equal(config.headers.get("x-robots-tag"), "noindex, nofollow");
});

test("streaming responses preserve existing directives and avoid duplicate Vary tokens", async () => {
  const response = new Response(new Blob(["body"]).stream(), {
    headers: { vary: "authorization, Accept-Encoding", "content-security-policy": "default-src 'self'" },
  });
  const result = responsePolicy(new Request("https://example.test/orders"), response);
  assert.equal(response.body, result.body);
  assert.equal(result.headers.get("vary"), "authorization, Accept-Encoding");
  assert.equal(result.headers.get("content-security-policy"), "default-src 'self'");
  assert.equal(await result.text(), "body");
  assert.equal(protect("/api/time", { init: { headers: { vary: "*" } } }).headers.get("vary"), "*");
  assert.match(fieldAssetHeaders(), /X-Robots-Tag: noindex, nofollow/);
});
