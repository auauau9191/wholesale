// Exercise the built member UI on loopback. --preview uses real scoped
// reads against disposable PostgreSQL, with only the identity provider stubbed.
import { exerciseHandoff, prepareHandoff } from "./handoff.mjs";
import { storefrontPrivacy } from "./privacy.mjs";
import { preparePreview, exercisePreview } from "./member-preview.mjs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { createServer } from "node:http";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";

const platforms = process.argv.includes("--platforms");
const workspace = platforms || process.argv.includes("--workspace");
const handoff = process.argv.includes("--handoff");
const preview = workspace || handoff || process.argv.includes("--preview");
const port = workspace ? 4264 : 4216;
const origin = "http://127.0.0.1:" + port;
const url = process.env.FIELD_TEST_DB;
assert.match(
  url || "",
  /^postgresql:\/\/postgres@127\.0\.0\.1:\d+\/postgres$/,
  "Use a disposable loopback cluster",
);
const database = "member_qa_" + randomUUID().replaceAll("-", "");
const memberUrl = url.replace(/\/postgres$/, "/" + database);
const admin = new pg.Client(url);
const persist = mkdtempSync(join(tmpdir(), "lotwise-member-"));
const list = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1));
const user = { id: "test", email: "buyer@example.test", role: "user" };
const records = {
  MemberProfile: [
    {
      user_email: user.email,
      status: "active",
      business_name: "Test buyer",
      paid_until: "2099-01-01",
    },
  ],
  Category: list(40, (i) => ({
    id: i,
    code: "C" + i,
    name: "Test category " + i,
    is_live: true,
  })),
  Supplier: list(120, (i) => ({
    id: i,
    supplier_code: "S" + i,
    headline: "Test supplier " + i,
    category_codes: ["C" + Math.ceil(i / 3)],
    pipeline_stage: "live",
    supplier_type: "factory",
    verification_score: 90,
  })),
  Product: list(360, (i) => ({
    id: i,
    product_id: "P" + i,
    supplier_code: "S" + Math.ceil(i / 3),
    category_code: "C" + Math.ceil(i / 9),
    name: "Test product " + i,
    status: "live",
    moq: 100,
  })),
  Hub: [
    { hub_code: "BNE", is_active: true },
    { hub_code: "SYD", is_active: false },
  ],
  SampleUnit: list(362, (i) => ({
    hub_code: i === 362 ? "SYD" : "BNE",
    id: i,
    product_id: "P360",
    status: "in_stock",
    is_master: i === 1,
  })),
};
function data({ entity, op, args }) {
  if (op === "me") return user;
  const [query = {}, options = {}] = args || [];
  const found = (records[entity] || []).filter((row) =>
    Object.entries(query).every(([k, v]) =>
      v?.$in ? v.$in.includes(row[k]) : Array.isArray(row[k]) ? row[k].includes(v) : row[k] === v,
    ),
  );
  const start = Number(options.cursor || 0),
    end = start + (options.limit || 100);
  return {
    items: found.slice(start, end),
    has_more: end < found.length,
    next_cursor: String(end),
  };
}
let release,
  identity,
  browser,
  proxy,
  server,
  created = false;
try {
  // The home link invokes a server loader. Exercise the real empty catalogue
  // response in a disposable database with no hosted bindings.
  await admin.connect();
  await admin.query("create database " + database);
  created = true;
  const db = new pg.Client(memberUrl);
  try {
    await db.connect();
    if (preview) {
      identity = await preparePreview(db, records, user);
      if (workspace) {
        await db.query(readFileSync("supabase/migrations/202612230001_account_requests.sql","utf8"));
        await db.query(`insert into public.member_profile (user_email,business_name,plan)
          values ('legacy@example.test','Pending business','annual');
          update public."order" set status='deposit_pending', timeline='[]' where order_no='WS-1041'`);
      }
      if (handoff) release = await prepareHandoff(admin, memberUrl, identity.actors);
    } else
      await db.query(
        "create table public.app_settings(id int,created_date date); create table public.product(id int,created_date date,product_id text,status text)",
      );
  } finally {
    await db.end();
  }
  server = spawn(
    process.execPath,
    [
      "node_modules/wrangler/bin/wrangler.js",
      "dev",
      "--config",
      "dist/server/wrangler.json",
      "--local",
      "--ip",
      "127.0.0.1",
      "--port",
      String(port),
      "--inspector-port",
      workspace ? "9264" : "9232",
      "--var",
      "VITE_SUPABASE_URL:" + (preview ? "http://127.0.0.1:" + identity.address().port : origin),
      ...(preview ? ["--var", "LOTWISE_MEMBER_PREVIEW:1", "--var", "VITE_SUPABASE_ANON_KEY:fixture"] : []),
      ...(workspace ? ["--var","LOTWISE_REQUESTS:1"] : []),
      ...(handoff ? ["--var", "LOTWISE_HANDOFF_PREVIEW:1", "--var", "LOTWISE_REVIEW_DESK:1"] : []),
      "--persist-to",
      persist,
      "--var",
      "DATABASE_URL:" + memberUrl,
    ],
    {
      stdio: ["ignore", "inherit", "inherit"],
      env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
    },
  );
  for (let i = 0; i < 80; i++) {
    if (server.exitCode !== null) throw new Error("Local preview did not start");
    if (
      await fetch(origin + "/browse")
        .then((r) => r.ok)
        .catch(() => false)
    )
      break;
    await delay(250);
  }
  // The handoff begins with a non-demo account to prove it is rejected.
  if (!handoff && !workspace) {
    await storefrontPrivacy(origin, preview);
    assert.equal((await fetch(origin + "/api/publication")).status, 404);
  }
  browser = await chromium.launch();
  const context = await browser.newContext({
    serviceWorkers: "block",
    viewport: { width: 390, height: 844 },
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  const mainPage = page;
  page.setDefaultTimeout(8500);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await context.route("**/*", (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (url.origin !== origin) return route.abort();
    if (preview) return route.continue();
    if (url.pathname === "/api/public-config")
      return route.fulfill({ json: { url: origin, key: "fixture" } });
    if (url.pathname === "/api/db") return route.fulfill({ json: { data: data(req.postDataJSON()) } });
    if (url.pathname.startsWith("/api/")) return route.fulfill({ status: 404, json: {} });
    return route.continue();
  });
  const snapshots = new Map();
  async function capture(name, page = mainPage) {
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => document.fonts.ready);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 0);
    }
    const html = await page.evaluate(() => {
      const doc = document.documentElement.cloneNode(true);
      // Preserve live control states when replaying the synthetic review screens.
      if (document.querySelector(".review-desk")) {
        const originals = document.querySelectorAll(".review-desk input,.review-desk textarea");
        doc.querySelectorAll(".review-desk input,.review-desk textarea").forEach((field, i) => {
          const src = originals[i];
          if (src.type === "checkbox") field.toggleAttribute("checked", src.checked);
          else if (src.type === "textarea") field.textContent = src.value;
          else field.setAttribute("value", src.value);
        });
      }
      doc
        .querySelectorAll("script,link[rel=modulepreload],link[rel=preload],link[rel=preconnect]")
        .forEach((n) => n.remove());
      // Reproduce the browser's offline-font fallback. Keep every local stylesheet.
      for (const tag of doc.querySelectorAll("link[rel=stylesheet]")) {
        const url = new URL(tag.href, location.href);
        if (url.origin === location.origin) tag.setAttribute("href", url.pathname + url.search);
        else tag.remove();
      }
      return "<!doctype html>" + doc.outerHTML;
    });
    snapshots.set("/" + name + ".html", html);
  }
  if (preview && !handoff && !workspace) {
    // Render the public example anonymously before installing the test login.
    for (const reducedMotion of ["no-preference", "reduce"]) {
      await page.emulateMedia({ reducedMotion });
      await page.goto(origin + "/", { waitUntil: "networkidle" });
      await page.getByRole("link", { name: "Sign in", exact: true }).first().waitFor();
      const text = await page.locator("body").innerText();
      assert.match(text, /Example phone case/);
      assert.doesNotMatch(text, /PRIVATE|Private staff notes|private@example\.test/);
      assert.deepEqual(errors, []);
    }
    await capture("home");
    await page.getByRole("button", { name: "Spec sheet", exact: true }).click();
    await page.getByText("A signed specification is unavailable for this product revision.").waitFor();
    await capture("home-spec");
  }
  await page.addInitScript(
    (user) =>
      localStorage.setItem(
        "wholesale-auth",
        JSON.stringify({
          access_token: "local-test",
          refresh_token: "fixture",
          user,
          expires_at: Math.floor(Date.now() / 1000) + 3600,
        }),
      ),
    user,
  );
  if (platforms) {
    const {exercisePlatforms}=await import("./platforms.mjs");
    await exercisePlatforms({browser,page,origin,capture});
    const {captureDrafts}=await import("./store-previews.mjs");
    await captureDrafts(browser,page,origin);
  } else if (workspace) {
    const { exerciseWorkspace } = await import("./workspace.mjs");
    await exerciseWorkspace(context, origin, identity, capture);
  } else if (handoff) await exerciseHandoff(page, origin, capture, release);
  else if (preview) await exercisePreview(page, origin, capture, identity);
  else {
    assert.equal((await fetch(origin + "/api/member-preview")).status, 404);
    await page.goto(origin + "/browse");
    const category = page.locator('a[href*="code=C40"]').first();
    await category.getByText("3 verified suppliers").waitFor();
    await capture("browse");
    await category.click();
    await page.getByText("Test supplier 120", { exact: true }).first().waitFor();
    assert.equal(await page.locator('a[href*="supplier?code=S"]').count(), 3);
    await capture("category");
    await page.locator('a[href*="supplier?code=S120"]').first().click();
    await page.getByText("Product catalogue", { exact: true }).waitFor();
    await page.getByText("360 sample units available").waitFor();
    assert.equal(await page.getByText("No sample units free to send").count(), 2);
    await capture("supplier");
    console.log(
      "PASS built member screens browse → final category → supplier with 360 sendable samples excluding a master and a closed hub",
    );
  }
  assert.deepEqual(errors, []);
  await browser.close();
  // Replay the rendered views for the standard gate. Static assets and link
  // checks still use the local preview, never a production account.
  proxy = createServer(async (req, res) => {
    const path = new URL(req.url, origin).pathname;
    if (snapshots.has(path)) {
      res.writeHead(200, { "content-type": "text/html;charset=utf-8" });
      return res.end(snapshots.get(path));
    }
    try {
      const upstream = await fetch(origin + req.url, { redirect: "manual" });
      res.writeHead(upstream.status, {
        "content-type": upstream.headers.get("content-type") || "application/octet-stream",
      });
      res.end(Buffer.from(await upstream.arrayBuffer()));
    } catch {
      res.writeHead(502);
      res.end();
    }
  });
  proxy.listen(port + 1, "127.0.0.1");
  await once(proxy, "listening");
  const gate = spawn(
    process.execPath,
    [
      "scripts/qa/check.mjs",
      "--base",
      "http://127.0.0.1:" + (port + 1),
      "--paths",
      [...snapshots.keys()].join(","),
      "--out",
      platforms ? "qa-report/gate-member-platforms" : workspace ? "qa-report/gate-workspace" : handoff
        ? "qa-report/gate-member-handoff"
        : preview
          ? "qa-report/gate-member-preview"
          : "qa-report/gate-member-expansion",
    ],
    { stdio: "inherit" },
  );
  assert.equal((await once(gate, "exit"))[0], 0);
} finally {
  identity?.close();
  proxy?.close();
  await browser?.close();
  if (server?.exitCode === null) {
    server.kill();
    await Promise.race([once(server, "exit"), delay(1500)]);
  }
  try {
    await release?.close();
    if (created) await admin.query("drop database " + database + " with (force)");
  } finally {
    await admin.end();
    rmSync(persist, { recursive: true, force: true });
  }
}
