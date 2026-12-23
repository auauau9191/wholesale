import assert from "node:assert/strict";
import { createRequire } from "node:module";

export async function exercisePlatforms({ browser, page, origin, capture }) {
  assert.equal(new URL(origin).hostname, "127.0.0.1");
  async function call(
    token,
    path,
    body,
    status = 200,
    viewer = { "local-test": "test", first: "legacy" }[token] ?? token,
  ) {
    const response = await fetch(origin + path, {
      method: body ? "POST" : "GET",
      headers: {
        ...(token && { Authorization: "Bearer " + token }),
        "Content-Type": "application/json",
        "X-Lotwise-Viewer": viewer,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    assert.equal(response.status, status, token + " " + path + " " + response.status);
    assert.match(response.headers.get("cache-control"), /no-store/);
    return response.json();
  }
  const endpoint = "/api/requests",
    buyer = "local-test";
  await call("", endpoint, null, 401);
  await call("", "/api/updates", null, 401);
  await call("desk", endpoint + "?queue", null, 403);
  await call(buyer, endpoint + "?queue", null, 403);
  await call(buyer, endpoint, { op: "delete-request", confirm: true }, 409, "legacy");
  await call(buyer, endpoint, { op: "ask", topic: "support", body: "a".repeat(9000) }, 413);
  await call(buyer, endpoint, { op: "delete-request", confirm: false }, 400);
  await call(buyer, endpoint, { op: "delete-request", confirm: true, owner_id: "staff" }, 400);
  await call("first", "/api/updates", null, 403);
  const feed = await call(buyer, "/api/updates?user_email=other@example.test");
  assert.doesNotMatch(
    JSON.stringify(feed),
    /OTHER-USER|PRIVATE|DEMO-|private@example|container_no|tracking_number|user_email/,
  );
  assert.ok(feed.items.some((x) => x.number === "REQ-1" && x.attention));
  assert.ok(feed.items.some((x) => x.number === "WS-1042"));
  const req = () => call("first", endpoint, { op: "delete-request", confirm: true });
  const [one, two] = await Promise.all([req(), req()]);
  const id = one.data.id;
  assert.equal(id, two.data.id);
  assert.equal((await call(buyer, endpoint)).data.length, 0);
  await call(buyer, endpoint, { op: "withdraw", id }, 409);
  await call("desk", endpoint, { op: "review", id }, 403);
  await call("staff", endpoint, { op: "review", id });
  await call("staff", endpoint, { op: "answer", id, reply: "done" }, 409);
  await call("first", endpoint, { op: "withdraw", id });
  await call("staff", endpoint, { op: "review", id }, 409);
  assert.equal((await call("staff", endpoint + "?queue")).data.length, 0);
  console.log("PASS account boundaries, duplicate requests, independent review, withdrawal and updates");
  const go = async (p) => {
    await page.goto(origin + p, { waitUntil: "networkidle" });
  };
  await go("/delete-account");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Request account deletion" }).click();
  await page.getByRole("button", { name: "Withdraw request" }).waitFor();
  await capture("deletion", page);
  await page.getByRole("button", { name: "Withdraw request" }).click();
  await page.getByText("Account deletion · Withdrawn").waitFor();
  await go("/support");
  await page.getByRole("textbox").fill("How do I read my delivery label?");
  await page.getByRole("button", { name: "Send request" }).click();
  await page.getByText("Support · Received").waitFor();
  const ticket = (await call("staff", endpoint + "?queue")).data[0];
  await call("staff", endpoint, { op: "review", id: ticket.id });
  await call("staff", endpoint, { op: "answer", id: ticket.id, reply: "Use Scan a label." });
  await page.getByRole("button", { name: "Refresh" }).click();
  await page.getByText(/Use Scan a label/).waitFor();
  await capture("support-request", page);
  await go("/updates");
  await page.getByRole("button", { name: "Samples", exact: true }).click();
  await page.getByText("Review your sample", { exact: false }).waitFor();
  await capture("updates", page);
  await page.getByText("Mark all in this view as read").click();
  await page.getByRole("button", { name: "Unread", exact: true }).click();
  assert.equal(await page.getByText("Review your sample", { exact: false }).count(), 0);
  await page.getByRole("button", { name: "Shipping", exact: true }).click();
  await page.locator(".lw-updates li a").first().waitFor();
  await capture("shipping", page);
  // Exercise consent and refresh without contacting a push service or showing a system alert.
  await page.evaluate(() => {
    window.testAlerts = [];
    Notification.requestPermission = async () => "granted";
    navigator.serviceWorker.getRegistration = async () => ({
      showNotification: async (title, options) => window.testAlerts.push({ title, options }),
    });
  });
  await page.getByRole("button", { name: "Alert me on this page" }).click();
  await page.getByText(/Alerts on while/).waitFor();
  assert.equal(await page.evaluate(() => window.testAlerts.length), 0);
  const changed = structuredClone(feed);
  changed.items[0].detail = "Changed PRIVATE test shipment";
  await page.route("**/api/updates", (route) => route.fulfill({ json: changed }));
  await page.getByRole("button", { name: "Refresh" }).click();
  await page.waitForFunction(() => window.testAlerts.length === 1);
  const alert = await page.evaluate(() => window.testAlerts[0]);
  assert.equal(alert.title, "Lotwise");
  assert.equal(alert.options.body, "There’s a new update in your account.");
  assert.doesNotMatch(JSON.stringify(alert), /PRIVATE|WS-|REQ-|@/);
  await page.getByRole("button", { name: "Turn off alerts" }).click();
  await page.unroute("**/api/updates");
  await go("/scan");
  const input = page.getByLabel("Sample reference");
  await input.fill("OTHER-USER");
  await input.press("Enter");
  await page.getByText(/No unique match/).waitFor();
  await input.fill("REQ-1");
  await input.press("Enter");
  await page.getByText(/View my samples/).waitFor();
  await page.addScriptTag({
    path: createRequire(import.meta.url).resolve("jsbarcode/dist/JsBarcode.all.min.js"),
  });
  const image = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    window.JsBarcode(canvas, "LOCAL-123", { format: "CODE128", width: 4, displayValue: false, height: 140 });
    return canvas.toDataURL().split(",")[1];
  });
  await page
    .getByLabel("Label photo")
    .setInputFiles({ name: "sample.png", mimeType: "image/png", buffer: Buffer.from(image, "base64") });
  await page.waitForFunction(
    () => document.querySelector("input[type=text],form input")?.value === "LOCAL-123",
  );
  await page.getByText(/View my samples/).waitFor();
  await page.setViewportSize({ width: 360, height: 780 });
  const columns = await page
    .locator(".lw-account-tools > section")
    .evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect().width));
  assert.ok(columns.length === 2 && columns.every((w) => w > 260));
  await capture("scan", page);
  console.log("PASS member deletion request, support reply, alerts, text and Code 128 photo lookup");
  const fresh = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const tab = await fresh.newPage();
  tab.setDefaultTimeout(12000);
  await tab.goto(origin + "/install", { waitUntil: "networkidle" });
  await tab.waitForFunction(() => navigator.serviceWorker.controller);
  const manifest = await (await fetch(origin + "/manifest.webmanifest")).json();
  for (const path of [
    ...manifest.icons.map((i) => i.src),
    ...manifest.shortcuts.map((i) => i.url),
    manifest.start_url,
  ]) {
    assert.equal(new URL(path, origin).origin, origin);
    assert.equal((await fetch(origin + path)).status, 200);
  }
  await tab.evaluate(() => {
    const ev = new Event("beforeinstallprompt", { cancelable: true });
    ev.prompt = () => {
      window.promptTest = true;
    };
    ev.userChoice = Promise.resolve({ outcome: "dismissed" });
    window.dispatchEvent(ev);
  });
  await tab.getByRole("button", { name: "Install on this device" }).click();
  await tab.getByText(/Installation didn/).waitFor();
  assert.ok(await tab.evaluate(() => window.promptTest));
  await fresh.setOffline(true);
  const offline = await tab.goto(origin + "/account?example=LOCAL-SECRET");
  assert.equal(offline.status(), 503);
  assert.doesNotMatch(await tab.content(), /LOCAL-SECRET/);
  assert.deepEqual(await tab.evaluate(() => caches.keys()), []);
  assert.equal(
    await tab.evaluate(() =>
      fetch("/api/updates").then(
        () => true,
        () => false,
      ),
    ),
    false,
  );
  await fresh.setOffline(false);
  await tab.getByText("Try again").click();
  await tab.waitForURL("**/login?**");
  await fresh.close();
  console.log("PASS browser installation prompt handling, offline privacy and reconnect");
}
