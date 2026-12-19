/** Only run against an empty, disposable loopback PostgreSQL cluster.
 * Test-only auth, uploads and static file server. Never imports hosted credentials. */
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createServer } from "node:http";
import { mkdirSync, readFileSync, readdirSync } from "node:fs";
import { extname } from "node:path";
import { once } from "node:events";
import { createHash, randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import pg from "pg";
import { chromium, webkit } from "playwright";
import worker from "../../field/worker.js";
import { PART, newVisit } from "../../src/field/model.js";

const useWebKit = process.argv.includes("--webkit");
const dbUrl = process.env.FIELD_TEST_DB;
assert.match(
  dbUrl || "",
  /^postgresql:\/\/postgres@127\.0\.0\.1:\d+\/postgres$/,
  "Set FIELD_TEST_DB to a disposable loopback database",
);
const admin = new pg.Client(dbUrl);
const people = { lin: randomUUID(), mei: randomUUID(), review: randomUUID(), unknown: randomUUID() };
const sessions = new Map();
let redemptions = 0;
let passwordUpdates = 0;
const puts = [];
let httpCut = false;
let interrupt = false,
  dropReceipt = false;
let url, browser, active, wrangler, persist;
const workerOrigin = "http://127.0.0.1:8834";
async function startWrangler() {
  persist = mkdtempSync(join(tmpdir(), "lotwise-qa-"));
  const vars = Object.entries(env)
    .filter(([, v]) => typeof v === "string")
    .flatMap(([k, v]) => ["--var", k + ":" + v]);
  wrangler = spawn(
    process.execPath,
    [
      "node_modules/wrangler/bin/wrangler.js",
      "dev",
      "--config",
      "field/wrangler.jsonc",
      "--local",
      "--ip",
      "127.0.0.1",
      "--port",
      "8834",
      "--inspector-port",
      "9231",
      "--persist-to",
      persist,
      ...vars,
    ],
    { stdio: ["ignore", "inherit", "inherit"], env: { ...process.env, WRANGLER_SEND_METRICS: "false" } },
  );
  for (let i = 0; i < 100; i++) {
    if (wrangler.exitCode !== null) throw Error("Local Wrangler failed");
    const response = await fetch(workerOrigin + "/api/config").catch(() => null);
    if (response?.ok && (await response.json()).url === url) return;
    await delay(150);
  }
  throw Error("Local Wrangler not ready");
}
const env = {
  FIELD_MODE: "staging",
  FIELD_VERIFY: "1",
  FIELD_PUBLISHABLE_KEY: "sb_publishable_fixture",
  FIELD_DATABASE_URL: dbUrl.replace("postgres@", "lotwise_field_worker@"),
  FIELD_STORAGE: "capped-postgres",
};
function session(name) {
  const id = people[name];
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = [
    "fixture",
    Buffer.from(JSON.stringify({ sub: id, exp })).toString("base64url"),
    "fixture",
  ].join(".");
  sessions.set(token, id);
  return {
    user: { id, email: name + "@example.test" },
    access_token: token,
    token_type: "bearer",
    expires_in: 3600,
    expires_at: exp,
    refresh_token: randomUUID(),
  };
}
const server = createServer(async (req, res) => {
  try {
    if (httpCut) return req.socket.destroy();
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    const send = (data) => {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(data));
    };
    const path = req.url.split("?")[0];
    if (path === "/auth/v1/health") return send({ ok: true });
    if (path === "/auth/v1/verify") {
      const { token_hash, type } = JSON.parse(body);
      if (req.method === "POST" && token_hash === "single-use-fixture" && type === "invite" && !redemptions) {
        redemptions++;
        return send(session("lin"));
      }
      res.statusCode = 403;
      return send({ code: "otp_expired", message: "Expired invitation" });
    }
    if (path === "/auth/v1/token") return send(session(JSON.parse(body).email.split("@")[0]));
    if (path === "/auth/v1/user") {
      const id = sessions.get(req.headers.authorization?.split(" ")[1]);
      if (!id) res.statusCode = 401;
      if (req.method === "PUT" && id === people.lin && JSON.parse(body).password === "fixture-invite") {
        passwordUpdates++;
        if (passwordUpdates === 1) {
          res.statusCode = 422;
          return send({ message: "Retry password setup" });
        }
      }
      return send({ id });
    }
    if (path.startsWith("/api/")) {
      if (interrupt && req.method === "PUT" && path.endsWith("/1")) {
        res.statusCode = 503;
        return send({ error: "retry" });
      }
      const init = {
        method: req.method,
        headers: { ...req.headers, "accept-encoding": "identity" },
        body: body.length ? body : undefined,
      };
      const response = wrangler
        ? await fetch(workerOrigin + path, init)
        : await worker.fetch(new Request(url + path, init), env);
      if (req.method === "PUT" && response.ok) puts.push(path);
      if (dropReceipt && path.startsWith("/api/visits/") && response.ok) {
        dropReceipt = false;
        res.statusCode = 503;
        return send({ error: "retry" });
      }
      res.writeHead(response.status, { "Content-Type": response.headers.get("content-type") });
      return res.end(Buffer.from(await response.arrayBuffer()));
    }
    const file = path === "/" ? "/index.html" : path;
    if (!/^\/(?:assets\/)?[\w.-]+\.(?:js|html|css|webmanifest|svg)$/.test(file)) {
      res.statusCode = 404;
      return res.end();
    }
    res.setHeader(
      "content-type",
      {
        ".js": "text/javascript",
        ".css": "text/css",
        ".webmanifest": "application/manifest+json",
        ".html": "text/html",
        ".svg": "image/svg+xml",
      }[extname(file)],
    );
    res.end(readFileSync("dist/field" + file));
  } catch (e) {
    console.error(e.message);
    res.statusCode = 500;
    res.end();
  }
});
const call = (actor, path, data) =>
  fetch(url + "/api/" + path, {
    headers: {
      "Content-Type": "application/json",
      authorization: actor ? "Bearer " + session(actor).access_token : "Bearer invalid",
    },
    method: data ? "POST" : "GET",
    body: JSON.stringify(data),
  });
const visits = async (actor) => (await (await call(actor, "visits")).json()).visits;
const button = (page, name) => page.getByRole("button", { name, exact: true }).first().click();
const tab = (page, name) => page.locator("nav").getByRole("button", { name, exact: true }).click();
const wait = (p, text) => p.getByText(text, { exact: false }).first().waitFor();
async function signIn(name) {
  const ctx = await browser.newContext({
    viewport: { width: 430, height: 932 },
    isMobile: true,
    hasTouch: true,
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(6500);
  active = p;
  p.on("pageerror", (e) => console.error("Page error", e.message));
  await p.goto(url);
  await wait(p, "Offline ready");
  await p.locator("input[name=email]").fill(name + "@example.test");
  await p.locator("input[name=password]").fill("fixture");
  await button(p, "Sign in");
  await wait(p, name.toUpperCase() + " ·");
  return p;
}
async function attach(page, name, bytes) {
  await page
    .locator("input[type=file]")
    .setInputFiles({ name, mimeType: "application/octet-stream", buffer: bytes });
  await wait(page, name);
  await page.locator(".progress").waitFor({ state: "hidden" });
}
const openVisit = async (p) => {
  active = p;
  await p.locator(".entry").first().click();
};
async function checkView(p, name) {
  for (const width of [360, 430, 1024]) {
    await p.setViewportSize({ width, height: 932 });
    assert.equal(
      await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
      0,
      name + " overflow at " + width,
    );
    if (width === 430) await p.screenshot({ path: "qa-report/field/" + name + ".png" });
  }
  await p.setViewportSize({ width: 430, height: 932 });
}
async function invitation() {
  const ctx = await browser.newContext({
    viewport: { width: 430, height: 932 },
    isMobile: true,
    hasTouch: true,
  });
  const p = await ctx.newPage();
  active = p;
  p.setDefaultTimeout(6500);
  const link = url + "/#invite=single-use-fixture";
  const submit = async (confirm = "fixture-invite") => {
    await p.locator("input[name=password]").fill("fixture-invite");
    await p.locator("input[name=confirm]").fill(confirm);
    await button(p, "Set password and sign in");
  };
  await p.goto(link);
  await wait(p, "Set your password");
  await checkView(p, "activate");
  assert.equal(new URL(p.url()).hash, "");
  await submit("other-password");
  await wait(p, "don’t match");
  assert.equal(redemptions, 0);
  await submit();
  await wait(p, "Choose a different password");
  await submit();
  await wait(p, "LIN ·");
  assert.equal(redemptions, 1);
  assert.equal(passwordUpdates, 2);
  // A prior sign-in must never be used to redeem a second person's link.
  const second = await ctx.newPage();
  active = second;
  await second.goto(link);
  await second.locator("input[name=password]").fill("fixture-invite");
  await second.locator("input[name=confirm]").fill("fixture-invite");
  await button(second, "Set password and sign in");
  await wait(second, "expired or was already used");
  assert.equal(passwordUpdates, 2);
  await ctx.close();
  console.log("PASS one-time invitation, mismatch, password retry, replay on signed-in device");
}
async function scenario() {
  assert.equal((await call(null, "visits")).status, 401);
  assert.equal((await call("unknown", "visits")).status, 403);
  assert.equal(
    (await worker.fetch(new Request(url + "/api/config"), { ...env, FIELD_MODE: "production" })).status,
    503,
  );
  const lin = await signIn("lin");
  const ctx = lin.context();
  // Playwright WebKit's offline switch also fails FileReader on in-memory blobs.
  // Drop all HTTP requests at the loopback server during capture and reopen on WebKit.
  if (useWebKit) httpCut = true;
  else await ctx.setOffline(true);
  await button(lin, "New visit");
  for (const [name, value] of Object.entries({
    legal: "Pearl River Test Works",
    site: "Test showroom",
    categories: "Kitchen, Catering",
    consent: "Rehearsal only",
  })) {
    await lin.locator("[name=" + name + "]").fill(value);
  }
  await lin.getByLabel("Second operator").fill("MEI");
  await checkView(lin, "company");
  await tab(lin, "Products");
  for (let i = 0; i < 3; i++) {
    if (i) await button(lin, "Add product");
    for (const [key, value] of Object.entries({
      name: "Pitcher " + i,
      category: i ? "Kitchen" : "Catering",
      price: "USD 4.20",
      moq: "100",
    })) {
      await lin
        .locator("[name=" + key + "]")
        .nth(i)
        .fill(value);
    }
  }
  await checkView(lin, "products");
  await tab(lin, "Files");
  await lin.evaluate(() => {
    Object.defineProperty(navigator, "storage", {
      configurable: true,
      value: { estimate: async () => ({ usage: 1, quota: 2 }) },
    });
  });
  await lin
    .locator("input[type=file]")
    .setInputFiles({ name: "oversize.pdf", mimeType: "application/pdf", buffer: Buffer.from("test") });
  await wait(lin, "Local storage unavailable");
  await lin.evaluate(() => {
    delete navigator.storage;
  });
  await attach(lin, "certificate.pdf", Buffer.from("synthetic document"));
  await lin.getByLabel("Evidence type").selectOption("photo");
  await lin.getByLabel("Link to").selectOption({ index: 1 });
  await attach(lin, "phone.jpg", Buffer.from("synthetic picture"));
  await lin.getByLabel("Evidence type").selectOption("production");
  const clip = Buffer.alloc(2 * PART + 2345, 33);
  await attach(lin, "DJI-test.mov", clip);
  await checkView(lin, "files");
  await tab(lin, "Review");
  await button(lin, "Sync draft");
  await wait(lin, "Queued");
  interrupt = true;
  if (useWebKit) {
    await wait(lin, "Connection interrupted");
    httpCut = false;
    await button(lin, "Retry sync");
  } else await ctx.setOffline(false);
  await wait(lin, "Connection interrupted");
  assert.equal(puts.length, 3);
  if (useWebKit) httpCut = true;
  else await ctx.setOffline(true);
  await lin.close();
  const p = await ctx.newPage();
  active = p;
  p.setDefaultTimeout(8000);
  await p.goto(url);
  await openVisit(p);
  await tab(p, "Files");
  await wait(p, "DJI-test.mov");
  await wait(p, "certificate.pdf");
  assert.equal(await p.getByText("On this device").count(), 3);
  console.log("PASS offline capture, partial upload and offline reopen");
  // Chromium can report online for a new tab even when its network is disconnected.
  assert.equal(
    await p.evaluate(() =>
      fetch("/api/config").then(
        () => true,
        () => false,
      ),
    ),
    false,
  );
  const noNetworkEvent = await p.evaluate(() => navigator.onLine);
  interrupt = false;
  dropReceipt = true;
  if (useWebKit) httpCut = false;
  else await ctx.setOffline(false);
  if (noNetworkEvent) await button(p, "Retry sync");
  await wait(p, "Connection interrupted");
  await button(p, "Retry sync");
  await wait(p, "Synced");
  assert.equal(puts.length, 5);
  const [first] = await visits("lin");
  assert.equal(first.version, 1);
  assert.ok(first.candidate);
  assert.equal(new Set(Object.values(first.numbers)).size, 3);
  assert.equal(first.body.products.length, 3);
  assert.equal(first.body.files[2].digest, createHash("sha256").update(clip).digest("hex"));
  assert.equal((await visits("review")).length, 0);
  assert.equal((await call("review", "files/" + first.body.files[0].id + "/0")).status, 404);
  const path = "visits/" + first.id;
  const attempt = (version, action, extra) => ({ version, action, requestId: randomUUID(), ...extra });
  assert.equal((await call("lin", path, attempt(1, "accept"))).status, 403);
  const other = newVisit();
  other.body.products[0].tag = first.body.products[0].tag;
  assert.equal(
    (await call("lin", "visits/" + other.id, attempt(0, "save", { body: other.body }))).status,
    409,
  );
  assert.equal((await visits("lin")).length, 1);
  console.log("PASS resume, lost receipt replay, private draft and duplicate tag rollback");
  const mei = await signIn("mei");
  await openVisit(mei);
  await tab(mei, "Files");
  await attach(mei, "partner.pdf", Buffer.from("second operator"));
  await button(mei, "Sync draft");
  await wait(mei, "Synced");
  active = p;
  await tab(p, "Company");
  await p.locator("[name=trading]").fill("Offline conflict");
  await button(p, "Sync draft");
  await wait(p, "Someone else saved");
  p.once("dialog", (dialog) => dialog.accept());
  await button(p, "Use server copy");
  await wait(p, "Synced");
  await tab(p, "Review");
  await button(p, "Submit for review");
  await wait(p, "Awaiting review");
  const [latest] = await visits("lin");
  assert.equal(latest.body.files.length, 4);
  assert.equal(latest.body.company.trading, undefined);
  assert.equal(
    (
      await call(
        "review",
        path,
        attempt(latest.version, "accept", { receipts: latest.body.files.map((f) => f.digest) }),
      )
    ).status,
    400,
  );
  const review = await signIn("review");
  await openVisit(review);
  await tab(review, "Files");
  await button(review, "Verify upload");
  await wait(review, "Verified");
  await tab(review, "Review");
  await review.getByLabel("Return a file").selectOption({ index: 1 });
  await review.getByLabel("Review note").fill("Please replace the document");
  await button(review, "Return for changes");
  await wait(review, "Returned");
  assert.equal((await call("unknown", "files/" + first.body.files[0].id + "/0")).status, 403);
  console.log("PASS partner attachment, explicit conflict, return reason and access control");
  const [returned] = await visits("lin");
  const rejectedCopy = structuredClone(returned.body);
  rejectedCopy.files[0].name = "renamed.pdf";
  const repeat = await call("lin", path, attempt(returned.version, "submit", { body: rejectedCopy }));
  assert.equal(repeat.status, 400);
  assert.equal((await repeat.json()).error, "replace");
  active = p;
  await button(p, "Visits");
  await button(p, "Refresh");
  await wait(p, "Returned");
  await openVisit(p);
  await wait(p, "Please replace");
  await tab(p, "Files");
  await button(p, "Remove");
  await attach(p, "replacement.pdf", Buffer.from("corrected"));
  await tab(p, "Review");
  await button(p, "Submit for review");
  await wait(p, "Awaiting review");
  assert.equal((await call("review", "files/" + first.body.files[0].id + "/0")).status, 404);
  active = review;
  await button(review, "Visits");
  await button(review, "Refresh");
  await wait(review, "Awaiting review");
  await openVisit(review);
  await tab(review, "Files");
  for (let i = 0; i < 4; i++) {
    await button(review, "Verify upload");
    await review.locator("a[download]").nth(i).waitFor();
  }
  await tab(review, "Review");
  await checkView(review, "review");
  await button(review, "Accept privately");
  await wait(review, "Accepted privately");
  const [final] = await visits("review");
  assert.equal(final.status, "accepted");
  assert.deepEqual(
    final.history.map((h) => h.action),
    ["save", "save", "submit", "return", "submit", "accept"],
  );
  assert.equal((await call("lin", path, attempt(final.version, "save", { body: final.body }))).status, 409);
  const remaining =
    64 * 1024 ** 2 - Number((await admin.query("select reserved from field.media_budget")).rows[0].reserved);
  const allocate = (actor) =>
    call(actor, "files", { id: randomUUID(), bytes: remaining, digest: "0".repeat(64) });
  const racing = await Promise.all([allocate("lin"), allocate("mei")]);
  assert.deepEqual(racing.map((r) => r.status).sort(), [200, 413]);
  assert.equal(
    Number((await admin.query("select reserved from field.media_budget")).rows[0].reserved),
    67108864,
  );
  const { id, bytes, digest } = first.body.files[0];
  assert.equal((await call("lin", "files", { id, bytes, digest })).status, 200);
  console.log("PASS concurrent 64 MiB limit and retry at capacity");
  sessions.clear();
  await button(review, "Visits");
  await button(review, "Refresh");
  await wait(review, "Sign in again");
  await button(review, "Türkçe");
  await wait(review, "Giriş yap");
  console.log("PASS private resubmission, verified download, independent review and immutable history");
}
await admin.connect();
try {
  const exists = await admin.query(
    "select 1 from pg_namespace where nspname='field' union all select 1 from pg_roles where rolname like 'lotwise_field_%'",
  );
  assert.equal(exists.rowCount, 0, "Use an empty test cluster");
  await admin.query("begin");
  const root = "field/supabase/migrations/";
  for (const f of readdirSync(root).sort()) {
    // Hosted credential creation uses Supabase Vault and is never part of local QA.
    if (f.endsWith("_provision_staging_worker_login.sql")) continue;
    await admin.query(readFileSync(root + f, "utf8"));
  }
  await admin.query("alter role lotwise_field_worker login");
  for (const name of ["lin", "mei", "review"])
    await admin.query("insert into field.staff(id,code,role) values($1,$2,$3)", [
      people[name],
      name.toUpperCase(),
      name === "review" ? "reviewer" : "operator",
    ]);
  await admin.query("commit");
  try {
    mkdirSync("qa-report/field", { recursive: true });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    url = "http://127.0.0.1:" + server.address().port;
    env.FIELD_SUPABASE_URL = url;
    if (process.argv.includes("--wrangler")) await startWrangler();
    browser = useWebKit
      ? await webkit.launch({ executablePath: webkit.executablePath() })
      : await chromium.launch();
    await invitation();
    await scenario();
  } catch (e) {
    if (active && !active.isClosed()) console.error((await active.locator("body").innerText()).slice(0, 550));
    throw e;
  } finally {
    await browser?.close();
    if (wrangler && wrangler.exitCode === null) {
      wrangler.kill();
      await Promise.race([once(wrangler, "exit"), delay(1500)]);
    }
    if (persist) rmSync(persist, { recursive: true, force: true });
    server.close();
    await admin.query(
      "drop schema field cascade;drop role lotwise_field_worker;drop role lotwise_field_access",
    );
  }
} finally {
  await admin.end();
}
