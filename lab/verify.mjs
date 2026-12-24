import assert from "node:assert/strict";
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
const host = process.env.LIVE_TEST
  ? "https://lotwise-test.nurali-rustamov-projects.workers.dev"
  : "http://127.0.0.1:4264";
const local = host.startsWith("http:");
const route =
  local || !process.env.HTTPS_PROXY ? null : new URL(process.env.HTTPS_PROXY);
const browser = await chromium.launch({
  headless: true,
  ...(!route
    ? {}
    : {
        proxy: {
          server: route.origin,
          ...(route.username
            ? {
                username: decodeURIComponent(route.username),
                password: decodeURIComponent(route.password),
              }
            : {}),
        },
      }),
});
try {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(local ? 13000 : 45000);
  page.on("pageerror", (e) => console.log("browser", e.message.slice(0, 144)));
  page.on("response", (r) => {
    if (r.status() >= 400)
      console.log(r.status(), new URL(r.url()).pathname.slice(0, 70));
  });
  await page.goto(host + "/lab", { waitUntil: "domcontentloaded" });
  const pass = readFileSync(process.env.LAB_PASS, "utf8").trim();
  const who = process.env.LAB_NAME || "CHECK";
  assert.equal(
    await page.evaluate(async () => (await fetch("/api/visits")).status),
    401,
  );
  await page.locator("[name=pass]").fill(pass);
  await page.locator("#enter").click();
  await page.locator("#desk").waitFor();
  console.log("menu", await page.locator("#welcome").innerText());
  if (!process.env.DRILL)
    await page.screenshot({ path: "../lab-out/menu.png", fullPage: true });
  console.log(
    "Session cookies",
    (await ctx.cookies()).map((c) => c.name),
  );
  const call = async (path, mode, body, status = 200, user = who) => {
    const { code, text } = await page.evaluate(
      async ({ path, mode, user, body }) => {
        const r = await fetch("/api/" + path, {
          method: body ? "POST" : "GET",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + user + "." + mode,
          },
          body: body ? JSON.stringify(body) : undefined,
        });
        return { code: r.status, text: await r.text() };
      },
      { path, mode, user, body },
    );
    if (code !== status)
      console.log("FAIL", mode, path, code, text.slice(0, 140));
    assert.equal(code, status);
    return JSON.parse(text);
  };
  await call(
    "db",
    "review",
    { op: "me" },
    401,
    who === "ALI" ? "YUSUF" : "ALI",
  );
  if (!process.env.DRILL) {
    const buyer = (await call("db", "buyer", { op: "me" })).data;
    assert.equal(buyer.role, "user");
    const admin = (await call("db", "review", { op: "me" })).data;
    assert.equal(admin.role, "admin");
    assert.notEqual(buyer.id, admin.id);
    await call("updates", "buyer");
    await call("member-preview?section=orders", "buyer");
    await call("requests?queue", "buyer", null, 403);
    await call("warehouse", "buyer", null, 403);
    for (const mode of ["ops", "review", "buyer", "finance"]) {
      const data = await call("visits", mode);
      console.log(
        mode,
        data.staff.code,
        data.staff.pilot,
        data.staff.expansion,
      );
      assert.equal(data.staff.pilot, mode);
    }
    await call("warehouse", "ops");
  }
  const item = async (ref) =>
    (await call("pilot", "finance")).orders.find((x) => x.ref === ref);
  const step = async (ref, mode, action, extra = {}) => {
    const { seq, version } = await item(ref);
    await call("pilot", mode, {
      seq,
      version,
      ref,
      requestId: crypto.randomUUID(),
      data: { action, ...extra },
    });
  };
  if (process.env.DRILL === "scan") {
    await page.locator('a[data-mode=buyer][href="/scan"]').click();
    await page.waitForURL(host + "/scan");
    await page.locator("input[type=file]").setInputFiles(process.env.OWN_LABEL);
    await page
      .getByText("REQ-" + who, { exact: false })
      .first()
      .waitFor();
    await page
      .locator("input[type=file]")
      .setInputFiles(process.env.OTHER_LABEL);
    await page.getByText("No unique match", { exact: false }).first().waitFor();
    console.log("PASS member sample, other member excluded", who);
  } else if (process.env.DRILL === "labels") {
    const labels = JSON.parse(readFileSync(process.env.LAB_LABELS, "utf8"));
    await Promise.all(
      labels.map(async (row) => {
        const found = (
          await call("warehouse/labels", "ops", { barcode: row.barcode })
        ).labels;
        assert.equal(found.length, 1);
        assert.equal(found[0].batch, row.batch);
        assert.equal(found[0].tag ?? null, row.tag);
        console.log("PASS", row.tag || row.batch, found[0].state);
      }),
    );
  } else if (process.env.DRILL === "access") {
    const [mine, desk, admin, member] = await Promise.all([
      call("pilot", "buyer"),
      call("visits", "ops"),
      call("db", "review", { op: "me" }),
      call("db", "buyer", { op: "me" }),
    ]);
    assert.equal(desk.staff.code, who);
    assert.equal(admin.data.role, "admin");
    assert.equal(member.data.role, "user");
    assert.deepEqual(
      mine.orders.map((o) => o.ref).sort(),
      ["AU", "CN", "QC", "RATE"].map((prefix) => prefix + "-" + who),
    );
    assert.ok(mine.orders.every((o) => !o.acceptedAt));
    console.log("PASS separate buyer references and staff access", who);
  } else if (process.env.DRILL) {
    await (
      await import("./paths.mjs")
    ).drill({ who, call, item, step }, process.env.DRILL);
  } else {
    const ref = "CN-" + who;
    const order = await item(ref);
    console.log("offer", order.quote.issues, order.settlement.stage);
    assert.equal(order.quote.issues.length, 0);
    if (who === "CHECK" && !order.acceptedAt) {
      const note = { note: "Simulated test" };
      const match = async (action) => {
        const row = await item(ref);
        const m = row.finance.pending.find((p) => p.kind === action)?.match;
        assert.ok(m, action);
        await step(ref, "finance", action, m);
      };
      await step(ref, "buyer", "accept");
      await match("deposit");
      await match("supplierDeposit");
      await step(ref, "ops", "manufacture", note);
      await step(ref, "review", "inspect", {
        outcome: "fail",
        report: "FAIL-01",
        ...note,
      });
      await step(ref, "ops", "correct", note);
      await step(ref, "review", "inspect", {
        outcome: "pass",
        report: "PASS-02",
        ...note,
      });
      await match("balance");
      await match("supplierBalance");
      for (const a of ["ship", "clear", "deliver"])
        await step(ref, "ops", a, note);
      await step(ref, "finance", "invoice", { invoice: "INV-" + ref });
      assert.equal((await item(ref)).settlement.stage, "reconciled");
      console.log("Full test order reconciled.");
    }
    for (const [mode, link, wide] of [
      ["buyer", "/browse"],
      ["buyer", "/orders"],
      ["buyer", "/scan"],
      ["buyer", "/updates"],
      ["review", "/admin", true],
      ["review", "/publication", true],
      ["ops", "/field/"],
    ]) {
      await page.setViewportSize(
        wide ? { width: 1440, height: 930 } : { width: 390, height: 844 },
      );
      await page.goto(host + "/lab", { waitUntil: "domcontentloaded" });
      await page
        .locator("a[data-mode=" + mode + '][href="' + link + '"]')
        .click();
      await page.waitForURL(host + link);
      await page.waitForTimeout(local ? 1350 : 3500);
      const body = await page.locator("body").innerText();
      console.log(link, body.slice(0, 185).replaceAll("\n", " "));
      await page.screenshot({
        path: "../lab-out/" + link.replaceAll("/", "") + ".png",
      });
      assert.doesNotMatch(
        body,
        /Something went wrong|Sign in at the test menu|Cannot read properties/,
      );
    }
    await page.getByText("Offline ready", { exact: true }).waitFor();
    await ctx.setOffline(true);
    await page.reload();
    await page.getByText("New visit", { exact: true }).waitFor();
    await ctx.setOffline(false);
    console.log("Offline shell passed");
  }
  await page.goto(host + "/lab", { waitUntil: "domcontentloaded" });
  await page.locator("#exit").click();
  await page.locator("#enter").waitFor();
  await call("visits", "ops", null, 401);
  console.log("Logout passed");
} finally {
  await browser.close();
}
