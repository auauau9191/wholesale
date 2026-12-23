import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { validateListing } from "./store-previews.mjs";
test("draft listing references the installed support and account routes", validateListing);
import { compareStatement } from "../../pilot/reconcile.js";
import { association } from "../../src/lib/associations.server.js";

const example = JSON.parse(readFileSync("pilot/statement.example.json", "utf8"));
const due = example.expected[0];
const paid = { ...due, status: "settled" };
const check = (expected, observed) => compareStatement({ expected, observed });

test("match unique posted transfers across refunds and charges without netting", () => {
  assert.equal(compareStatement(example).matched, 2);
  const expected = [
    "deposit",
    "balance",
    "supplierDeposit",
    "supplierBalance",
    "recovery",
    "refund",
    "membership",
    "membershipRefund",
  ].map((kind, i) => ({ ...due, id: "TX-" + i, kind }));
  const result = check(expected, expected.map((row) => ({ ...row, status: "settled" })).reverse());
  assert.equal(result.status, "matched");
  assert.equal(result.totals.length, 8);
  assert.ok(result.totals.every((t) => t.matched === 7500 && t.expected === t.settled));
  const mismatch = check(
    [due, { ...due, id: "D2" }],
    [
      { ...paid, cents: 7400 },
      { ...paid, id: "D2", cents: 7600 },
    ],
  );
  assert.equal(mismatch.status, "review");
  assert.equal(mismatch.totals[0].matched, 0);
  assert.equal(mismatch.exceptions.length, 2);
});

test("require exact references, counterparties, currencies, kinds, amounts and status", () => {
  for (const [key, value] of Object.entries({
    ref: "REF-2",
    party: "OTHER",
    currency: "NZD",
    kind: "refund",
    cents: 11,
  })) {
    const result = check([due], [{ ...paid, [key]: value }]);
    assert.deepEqual(result.exceptions, [{ id: due.id, reasons: [key] }]);
    assert.equal(result.matched, 0);
    assert.doesNotMatch(JSON.stringify(result), /OTHER|BUYER-A|ORD-1|REF-2/);
  }
  for (const status of ["pending", "disputed", "reversed"]) {
    const report = check([due], [{ ...paid, status }]);
    assert.equal(report.totals[0].settled, 0);
    assert.deepEqual(report.exceptions[0].reasons, [status]);
  }
  assert.deepEqual(check([due, due], [paid, paid]).exceptions[0].reasons, [
    "duplicate-ledger",
    "duplicate-statement",
  ]);
  assert.deepEqual(
    check([due], [{ ...paid, id: "ZZ" }]).exceptions.map((x) => x.reasons),
    [["missing"], ["unexpected"]],
  );
  assert.equal(check([], []).status, "empty");
});
test("malformed or oversized amounts never produce clearance", () => {
  for (const cents of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, "10"]) {
    assert.throws(() => check([{ ...due, cents }], [paid]));
  }
  assert.throws(() => check([{ ...due, cents: Number.MAX_SAFE_INTEGER }, due], []), RangeError);
  assert.throws(() => check([due], [{ ...paid, account: "sensitive" }]));
  for (const [input, code] of [
    [JSON.stringify(example), 0],
    [JSON.stringify({ ...example, observed: [] }), 1],
    ['{"account":"sensitive"}', 2],
  ]) {
    const run = spawnSync(process.execPath, ["scripts/qa/reconcile.mjs"], { input, encoding: "utf8" });
    assert.equal(run.status, code);
    assert.doesNotMatch(run.stderr + run.stdout, /sensitive|BUYER-A/);
  }
});
const env = {
  LOTWISE_HOST: "member.example.test",
  LOTWISE_APPLE_TEAM_ID: "A25B000000",
  LOTWISE_ANDROID_SHA256: Array(32).fill("e5").join(":"),
};
test("only claim a configured HTTPS host, exact platform identities and approved app paths", async () => {
  const paths = ["/orders", "/samples", "/updates", "/product"];
  for (const [path, key] of [
    ["apple-app-site-association", "LOTWISE_APPLE_TEAM_ID"],
    ["assetlinks.json", "LOTWISE_ANDROID_SHA256"],
  ]) {
    const url = "https://member.example.test/.well-known/" + path;
    const req = new Request(url);
    for (const wrong of [{}, { ...env, [key]: "invalid" }, { ...env, LOTWISE_HOST: "other.example.test" }])
      assert.equal(association(req, wrong).status, 404);
    for (const bad of [url.replace("https:", "http:"), url + "?x", url.replace(".test/", ".test:8080/")])
      assert.equal(association(new Request(bad), env).status, 404);
    assert.equal(association(new Request(url, { method: "POST" }), env).status, 404);
    assert.equal(association(new Request(url, { method: "HEAD" }), env).body, null);
    const response = association(req, env);
    assert.equal(response.headers.get("content-type"), "application/json");
    const data = await response.json();
    if (key.includes("APPLE"))
      assert.deepEqual(data.applinks.details, [{ appID: env[key] + ".au.lotwise.member", paths }]);
    else
      assert.deepEqual(data[0].target, {
        namespace: "android_app",
        package_name: "au.lotwise.member",
        sha256_cert_fingerprints: [env[key].toUpperCase()],
      });
  }
  assert.equal(association(new Request("https://member.example.test/orders"), env), null);
  const android = readFileSync("platforms/android/app/src/main/AndroidManifest.xml", "utf8");
  assert.deepEqual([...android.matchAll(/android:path="([^"]+)"/g)].map((m) => m[1]).sort(), paths.sort());
});
test("installable icons have the advertised PNG dimensions and shortcuts are local", () => {
  const manifest = JSON.parse(readFileSync("public/manifest.webmanifest", "utf8"));
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.id, "/");
  for (const link of [manifest.start_url, ...manifest.shortcuts.map((i) => i.url)])
    assert.match(link, /^\/[a-z-]+$/);
  for (const { type, src, sizes } of manifest.icons) {
    if (type !== "image/png") continue;
    const data = readFileSync("public" + src);
    assert.equal(data.subarray(1, 4).toString(), "PNG");
    assert.equal(sizes, data.readUInt32BE(16) + "x" + data.readUInt32BE(20));
  }
});
