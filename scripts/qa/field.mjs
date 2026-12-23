/** Only run against an empty, disposable loopback PostgreSQL cluster.
 * Test-only auth, uploads and static file server. Never imports hosted credentials. */
import { fieldPrivacy } from "./privacy.mjs";
import { expansionScenario } from "./expansion.mjs";
import { pilotScenario } from "./pilot.mjs";
import { warehouseScenario } from "./warehouse.mjs";
import { restoreDrill } from "./field-restore.mjs";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createServer } from "node:http";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { extname } from "node:path";
import { once } from "node:events";
import { createHash, randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import pg from "pg";
import { chromium, webkit } from "playwright";
import worker from "../../field/worker.js";
import { PART, newVisit } from "../../src/field/model.js";

const r2 = process.argv.includes("--r2");
if (r2)
  assert.ok(
    process.argv.includes("--wrangler") && !process.argv.includes("--restore"),
    "Use --r2 only with local Wrangler and without the PG-only restore drill",
  );
const pilot = process.argv.includes("--pilot");
const expandOnly = process.argv.includes("--expansion-only");
const expand = expandOnly || process.argv.includes("--expansion");
if (expandOnly) assert.ok(!pilot && !process.argv.includes("--restore") && !r2);
const stock = expand || pilot || process.argv.includes("--warehouse");
const useWebKit = process.argv.includes("--webkit");
const dbUrl = process.env.FIELD_TEST_DB;
assert.match(
  dbUrl || "",
  /^postgresql:\/\/postgres@127\.0\.0\.1:\d+\/postgres$/,
  "Set FIELD_TEST_DB to a disposable loopback database",
);
const admin = new pg.Client(dbUrl);
const people = {
  lin: randomUUID(),
  mei: randomUUID(),
  review: randomUUID(),
  review2: randomUUID(),
  unknown: randomUUID(),
};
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
  let config = "field/wrangler.jsonc";
  if (r2) {
    const local = JSON.parse(readFileSync(config, "utf8"));
    local.main = join(process.cwd(), "field", "worker.js");
    local.assets.directory = join(process.cwd(), "dist", "field");
    local.r2_buckets = [{ binding: "FIELD_MEDIA", bucket_name: "lotwise-test-only" }];
    config = join(persist, "test.jsonc");
    writeFileSync(config, JSON.stringify(local));
  }
  const vars = Object.entries(env)
    .filter(([, v]) => typeof v === "string")
    .flatMap(([k, v]) => ["--var", k + ":" + v]);
  wrangler = spawn(
    process.execPath,
    [
      "node_modules/wrangler/bin/wrangler.js",
      "dev",
      "--config",
      config,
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
  FIELD_EXPANSION: expand ? "1" : "0",
  FIELD_PILOT: pilot ? "1" : "0",
  FIELD_WAREHOUSE: stock ? "1" : "0",
  FIELD_VERIFY: "1",
  FIELD_PUBLISHABLE_KEY: "sb_publishable_fixture",
  FIELD_DATABASE_URL: dbUrl.replace("postgres@", "lotwise_field_worker@"),
  FIELD_STORAGE: r2 ? "private-r2" : "capped-postgres",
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
        ? await fetch(workerOrigin + req.url, init)
        : await worker.fetch(new Request(url + req.url, init), env);
      if (req.method === "PUT" && response.ok) puts.push(path);
      if (dropReceipt && path.startsWith("/api/visits/") && response.ok) {
        dropReceipt = false;
        res.statusCode = 503;
        return send({ error: "retry" });
      }
      if (response.headers.has("cache-control"))
        res.setHeader("Cache-Control", response.headers.get("cache-control"));
      res.writeHead(response.status, { "Content-Type": response.headers.get("content-type") });
      return res.end(Buffer.from(await response.arrayBuffer()));
    }
    const file = path === "/" ? "/index.html" : path;
    if (!/^\/(?:assets\/)?[\w.-]+\.(?:js|html|css|webmanifest|svg|png|woff2|txt)$/.test(file)) {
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
        ".woff2": "font/woff2",
        ".png": "image/png",
        ".txt": "text/plain",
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
async function storageSwitch() {
  const body = Buffer.from("fixture"),
    id = randomUUID();
  const hash = (data) => createHash("sha256").update(data).digest("hex");
  const put = (id, data) =>
    fetch(url + "/api/files/" + id + "/0", {
      method: "PUT",
      body: data,
      headers: { authorization: "Bearer " + session("lin").access_token, "x-part-sha": hash(data) },
    });
  const reg = await call("lin", "files", { id, bytes: body.length, digest: hash(body) });
  assert.equal(reg.status, 200);
  assert.equal((await put(id, body)).status, 200);
  // Reproduce a successful object write followed by a lost database transaction.
  await admin.query("update field.files set hashes='{}' where id=$1 and visit is null", [id]);
  assert.equal((await put(id, Buffer.from("changed"))).status, 409);
  assert.equal((await put(id, body)).status, 200);
  assert.deepEqual(Buffer.from(await (await call("lin", "files/" + id + "/0")).arrayBuffer()), body);
  assert.equal((await call("mei", "files/" + id + "/0")).status, 404);
  // A legacy reservation continues on PostgreSQL even with R2 now selected.
  const legacy = randomUUID();
  await admin.query("insert into field.files(id,owner,bytes,digest) values ($1,$2,$3,$4)", [
    legacy,
    people.lin,
    body.length,
    hash(body),
  ]);
  assert.equal((await put(legacy, body)).status, 200);
  assert.deepEqual(
    (await admin.query("select content from field.parts where file=$1", [legacy])).rows[0].content,
    body,
  );
  assert.deepEqual(Buffer.from(await (await call("lin", "files/" + legacy + "/0")).arrayBuffer()), body);
  console.log(
    "PASS immutable private R2 retry, lost acknowledgement, owner checks and legacy PostgreSQL reads",
  );
}
async function concurrentRegistration() {
  // Use real Worker requests, independent documents, two operators' visibility
  // scopes and two reviewer sessions. Neither reviewer can assume their hint
  // is still current after another review completes.
  async function submit(legal, registration) {
    const v = newVisit();
    Object.assign(v.body.company, {
      legal,
      registration,
      site: "Factory",
      categories: "Kitchen",
      consent: "Test",
    });
    Object.assign(v.body.products[0], {
      name: "Jug",
      category: "Kitchen",
      moq: "100",
      price: "USD 2",
      model: "F-1",
    });
    const bytes = Buffer.from("synthetic licence " + v.id);
    const digest = createHash("sha256").update(bytes).digest("hex");
    const f = { id: randomUUID(), bytes: bytes.length, digest };
    assert.equal((await call("lin", "files", f)).status, 200);
    const put = await fetch(url + "/api/files/" + f.id + "/0", {
      method: "PUT",
      body: bytes,
      headers: { authorization: "Bearer " + session("lin").access_token, "x-part-sha": digest },
    });
    assert.equal(put.status, 200);
    v.body.files.push({ ...f, kind: "registration", name: "test.pdf", product: null, revision: "" });
    const write = await call("lin", "visits/" + v.id, {
      version: 0,
      body: v.body,
      requestId: randomUUID(),
      action: "submit",
    });
    assert.equal(write.status, 200);
    return { v, f };
  }
  const a = await submit("Sample Factory", "CN-002");
  const b = await submit("ＳＡＭＰＬＥ  Factory", "cn 002");
  const tickets = [a, b];
  const actors = ["review", "review2"];
  const decide = (i, decision) =>
    call(actors[i], "visits/" + tickets[i].v.id, {
      action: "accept",
      version: 1,
      requestId: randomUUID(),
      receipts: [tickets[i].f.digest],
      supplierDecision: decision,
    });
  const read = async (actor, ticket) => {
    const res = await call(actor, "files/" + ticket.f.id + "/0");
    assert.equal(res.status, 200);
    await res.arrayBuffer();
  };
  for (const [i, ticket] of tickets.entries()) {
    assert.equal((await visits(actors[i])).find((v) => v.id === ticket.v.id).match, "new");
    await read(actors[i], ticket);
  }
  const results = await Promise.all([decide(0, "new"), decide(1, "new")]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const loser = results.findIndex((r) => r.status === 409);
  assert.equal((await results[loser].json()).error, "identity");
  const pending = (await visits(actors[loser])).find((v) => v.id === tickets[loser].v.id);
  assert.equal(pending.version, 1);
  assert.match(pending.match, /^S-[0-9]+$/);
  assert.equal((await decide(loser, "S-999999")).status, 409);
  assert.equal((await decide(loser, pending.match)).status, 200);
  const { visits: all, overview } = await (await call("review", "visits")).json();
  assert.equal(all.filter((v) => v.supplier === pending.match).length, 2);
  assert.equal(overview.progress.suppliers, 2);
  assert.equal(overview.progress.products, 4);
  assert.equal(overview.progress.repeated, 1);
  const scoped = await (await call("mei", "visits")).json();
  assert.equal(scoped.visits.length, 1);
  assert.equal(scoped.overview.progress.suppliers, 1);
  assert.equal((await call("mei", "files/" + a.f.id + "/0")).status, 404);
  for (const [name, number] of [
    ["Another factory", "CN002"],
    ["Sample Factory", "CN333"],
  ]) {
    tickets[0] = await submit(name, number);
    const check = (await visits("review")).find((v) => v.id === tickets[0].v.id);
    assert.equal(check.match, "conflict");
    await read("review", tickets[0]);
    assert.equal((await decide(0, "new")).status, 409);
    assert.equal((await decide(0, pending.match)).status, 409);
  }
  assert.equal((await admin.query("select * from field.suppliers")).rowCount, 2);
  console.log(
    "PASS concurrent supplier reviews, explicit relinking, identity mismatches and scoped launch totals",
  );
}
async function scenario() {
  assert.equal((await call(null, "visits")).status, 401);
  assert.equal((await call("unknown", "visits")).status, 403);
  assert.equal(
    (await worker.fetch(new Request(url + "/api/config"), { ...env, FIELD_MODE: "production" })).status,
    503,
  );
  await admin.query("update field.staff set active=false where role='reviewer'");
  const lin = await signIn("lin");
  await wait(lin, "No reviewer assigned");
  const ctx = lin.context();
  // Playwright WebKit's offline switch also fails FileReader on in-memory blobs.
  // Drop all HTTP requests at the loopback server during capture and reopen on WebKit.
  if (useWebKit) httpCut = true;
  else await ctx.setOffline(true);
  await button(lin, "New visit");
  for (const [name, value] of Object.entries({
    legal: "Pearl River Test Works",
    registration: "CN-TEST001",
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
      model: "PR-" + i,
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
  assert.equal(await lin.getByRole("button", { name: "Submit for review" }).isDisabled(), true);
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
  assert.equal((await call("review", "visits")).status, 403);
  const path = "visits/" + first.id;
  const attempt = (version, action, extra) => ({ version, action, requestId: randomUUID(), ...extra });
  assert.equal((await call("lin", path, attempt(1, "accept"))).status, 403);
  const blocked = await call("lin", path, attempt(1, "submit", { body: first.body }));
  assert.equal(blocked.status, 409);
  assert.equal((await blocked.json()).error, "reviewer");
  assert.equal((await visits("lin"))[0].version, 1);
  await admin.query("update field.staff set active=true where role='reviewer'");
  assert.equal((await visits("review")).length, 0);
  assert.equal((await call("review", "files/" + first.body.files[0].id + "/0")).status, 404);
  console.log("PASS missing reviewer blocks submission without locking the draft");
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
  await wait(review, "Create a new supplier");
  const approval = review.getByRole("button", { name: "Accept privately" });
  assert.equal(await approval.isDisabled(), true);
  const [resubmitted] = await visits("review");
  const unconfirmed = await call(
    "review",
    path,
    attempt(resubmitted.version, "accept", {
      receipts: resubmitted.body.files.map((f) => f.digest),
    }),
  );
  assert.equal((await unconfirmed.json()).error, "identity");
  await review.getByRole("checkbox").check();
  await checkView(review, "review");
  await button(review, "Accept privately");
  await wait(review, "Accepted privately");
  const [final] = await visits("review");
  assert.equal(final.status, "accepted");
  assert.match(final.supplier, /^S-[0-9]+$/);
  const overview = (await (await call("lin", "visits")).json()).overview;
  assert.equal(overview.progress.products, 3);
  assert.equal(overview.progress.suppliers, 1);
  assert.equal(overview.progress.covered, 0);
  await button(review, "Visits");
  await review.locator(".coverage summary").click();
  await wait(review, "2 products");
  await checkView(review, "progress");
  await button(review, "Türkçe");
  await checkView(review, "progress-tr");
  await button(review, "English");
  await openVisit(review);
  assert.deepEqual(
    final.history.map((h) => h.action),
    ["save", "save", "submit", "return", "submit", "accept"],
  );
  assert.equal((await call("lin", path, attempt(final.version, "save", { body: final.body }))).status, 409);
  await concurrentRegistration();
  if (r2) {
    assert.equal((await admin.query("select * from field.parts")).rowCount, 0);
    assert.ok(
      (await admin.query("select 1 from field.files where storage='private-r2' and visit is not null"))
        .rowCount > 0,
    );
    console.log("PASS Wrangler private object storage with no file bytes in PostgreSQL");
    await storageSwitch();
  }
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
  if (stock) {
    for (const migration of readdirSync("warehouse/migrations")
      .filter((n) => n.endsWith(".sql"))
      .sort()) {
      await admin.query(readFileSync("warehouse/migrations/" + migration, "utf8"));
    }
    await admin.query("grant lotwise_warehouse_access to lotwise_field_worker");
  }
  if (pilot) {
    for (const migration of readdirSync("pilot/migrations")
      .filter((n) => n.endsWith(".sql"))
      .sort()) {
      await admin.query(readFileSync("pilot/migrations/" + migration, "utf8"));
    }
    await admin.query("grant lotwise_pilot_access to lotwise_field_worker");
  }
  if (expand) {
    for (const migration of readdirSync("expansion/migrations")
      .filter((n) => n.endsWith(".sql"))
      .sort())
      await admin.query(readFileSync("expansion/migrations/" + migration, "utf8"));
    await admin.query("grant lotwise_expansion_access to lotwise_field_worker");
  }
  await admin.query("alter role lotwise_field_worker login");
  for (const name of ["lin", "mei", "review", "review2"])
    await admin.query("insert into field.staff(id,code,role) values($1,$2,$3)", [
      people[name],
      name.toUpperCase(),
      name.startsWith("review") ? "reviewer" : "operator",
    ]);
  await admin.query("commit");
  try {
    mkdirSync("qa-report/field", { recursive: true });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    url = "http://127.0.0.1:" + server.address().port;
    env.FIELD_SUPABASE_URL = url;
    if (process.argv.includes("--wrangler")) {
      await startWrangler();
      await fieldPrivacy(workerOrigin);
    }
    browser = useWebKit
      ? await webkit.launch({ executablePath: webkit.executablePath() })
      : await chromium.launch();
    if (!expandOnly) {
      await invitation();
      await scenario();
      if (!pilot) {
        assert.equal((await call("lin", "pilot")).status, 404);
        assert.equal((await call("lin", "pilot/audit/CN-01")).status, 404);
      }
      if (stock)
        await warehouseScenario({
          admin,
          people,
          call,
          signIn,
          button,
          wait,
          checkView,
          pilotTest: pilot ? pilotScenario : null,
        });
      else assert.equal((await call("lin", "warehouse")).status, 404);
    }
    if (expand) await expansionScenario({ admin, people, call, signIn, button, wait, checkView });
    else assert.equal((await call("lin", "expansion")).status, 404);
    if (process.argv.includes("--restore")) await restoreDrill(admin, dbUrl, stock, pilot, expand);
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
    if (expand) await admin.query("drop schema expansion cascade;drop role lotwise_expansion_access");
    if (pilot)
      await admin.query(
        "drop schema pilot cascade;drop role lotwise_pilot_import;drop role lotwise_pilot_access",
      );
    if (stock) await admin.query("drop schema warehouse cascade; drop role lotwise_warehouse_access");
    await admin.query(
      "drop schema field cascade;drop role lotwise_field_worker;drop role lotwise_field_access",
    );
  }
} finally {
  await admin.end();
}
