import { accessFixture, publicExample, verifyAccess } from "./launch-access.mjs";
import { seedOrders, verifyOrders, exerciseOrders } from "./member-orders.mjs";
import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { ENTITIES } from "../../src/lib/backend/schema.js";

export async function preparePreview(db, records, user) {
  // Only table DDL from the repository, never a seed or an imported row.
  const schema = readFileSync("supabase/schema.sql", "utf8");
  await db.query(schema.match(/create table if not exists public\.\w+ \([\s\S]*?\n\);/gi).join("\n"));
  const insert = async (model, rows) => {
    // Use defaults for omitted fields, including is_demo.
    const keys = Object.keys(rows[0]);
    const cols = keys.map((k) => '"' + k + '"').join(",");
    const table = "public." + ENTITIES[model].table;
    await db.query(
      "insert into " +
        table +
        " (" +
        cols +
        ") select " +
        cols +
        " from jsonb_populate_recordset(null::" +
        table +
        ", $1::jsonb)",
      [JSON.stringify(rows)],
    );
  };
  await insert("User", [{ ...user, auth_id: "auth-test", membership_active: true }]);
  await insert("MemberProfile", [
    { ...records.MemberProfile[0], payment_status: "settled", plan: "annual", phone: "PRIVATE" },
  ]);
  await insert("AppSettings", [{ id: "test-settings", is_demo: false }]);
  await insert("Category", records.Category);
  await insert("Hub", records.Hub);
  await insert(
    "Supplier",
    records.Supplier.map((s) => ({
      ...s,
      contact_email: "private@example.test",
      visit_date: "2025-01-13",
      filmed_date: "2025-01-15",
      checks_passed: [
        "Private staff notes",
        "Own quality control before packing",
        "Production lines match the price list",
      ],
      video_url: "https://example.test/private",
    })),
  );
  const names = [
    "Brushed steel milk jug",
    "Cotton kitchen apron",
    "Enamel pour-over kettle",
    "Glass coffee server",
    "Maple serving board",
  ];
  const products = records.Product.map((p, i) => ({
    ...p,
    name: names[i] || (i === 359 ? "Zinc storage tray" : "Storage box " + p.product_id),
    colours: [{ name: "Forest" }, { name: "Sand" }],
    current_spec_revision: "R2",
    lead_time_days: 14 + (i % 15),
  }));
  await insert("Product", products);
  await insert("SpecRevision", [
    {
      product_id: "P1",
      status: "signed",
      revision: "R2",
      signed_date: "2025-04-02",
      document_url: "https://example.test/private.pdf",
      materials: "Stainless steel",
      weight_g: 330,
      dimensions_mm: "120 × 85 × 110",
      finish: "Brushed",
      packaging: "Individual carton",
    },
    {
      product_id: "P2",
      status: "signed",
      revision: "R1",
      signed_date: "2025-04-02",
      document_url: "https://example.test/old.pdf",
    },
    {
      product_id: "P360",
      status: "signed",
      revision: "R2",
      signed_date: "2025-04-02",
      document_url: "https://example.test/private.pdf",
    },
  ]);
  await insert(
    "SampleUnit",
    [...records.SampleUnit, { ...records.SampleUnit[1], id: 363, product_id: "P1" }].map((u) => ({
      ...u,
      unit_id: "UNIT-" + u.id,
      revision: "R2",
      colour: "Forest",
      qc_result: "match",
      qc_checked_on: "2025-06-20",
      shelf_location: "PRIVATE-SHELF",
    })),
  );
  await insert("SampleRequest", [
    {
      request_no: "REQ-1",
      user_email: user.email,
      product_id: "P1",
      status: "delivered",
      decision_due: "2025-07-20",
      delivered_on: "2025-07-01",
      carrier: "Test carrier",
      tracking_number: "LOCAL-123",
    },
    { request_no: "REQ-2", user_email: user.email, product_id: "P2", status: "requested" },
    { request_no: "OTHER-USER", user_email: "other@example.test", product_id: "P1", status: "requested" },
  ]);
  await insert("SampleRequest", [
    {
      request_no: "DEMO-REQUEST",
      user_email: user.email,
      product_id: "P1",
      status: "dispatched",
      is_demo: true,
      carrier: "DEMO-CARRIER",
      tracking_number: "DEMO-TRACKING",
      created_date: "2026-05-01T00:00:00Z",
    },
  ]);
  await seedOrders(insert, user);
  await publicExample(insert);
  const actors = await accessFixture(db, user);
  const identity = createServer((req, res) => {
    const actor = actors.get(req.headers.authorization);
    if (req.url !== "/auth/v1/user" || !actor) {
      res.writeHead(401);
      return res.end();
    }
    if (identity.unavailable) {
      res.writeHead(503);
      return res.end();
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(actor));
  });
  identity.actors = actors;
  identity.listen(0, "127.0.0.1");
  await once(identity, "listening");
  return identity;
}

export async function exercisePreview(page, origin, capture, identity) {
  const api = origin + "/api/member-preview";
  assert.equal((await fetch(api)).status, 401);
  const response = await fetch(api + "?user_email=other@example.test", {
    headers: { authorization: "Bearer local-test" },
  });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control"), /private, no-store/);
  const result = await response.json();
  assert.equal(result.viewer, "test");
  assert.equal(result.products.length, 360);
  assert.equal(result.products.at(-1).samples, 360);
  assert.equal(result.requests.length, 2);
  assert.doesNotMatch(JSON.stringify(result), /OTHER-USER|UNIT-|PRIVATE|Private staff notes|example.test/);
  assert.ok(!("orders" in result));
  await verifyOrders(api);
  await verifyAccess(origin);
  await page.goto(origin + "/product?id=P1");
  await page.getByText(/^spec R2 · signed /).waitFor();
  await page.getByText("Brushed steel milk jug", { exact: true }).first().waitFor();
  await capture("product");
  await page.goto(origin + "/product?id=P2");
  await page.getByText("spec R2 · signature unconfirmed", { exact: true }).waitFor();
  await capture("unconfirmed");
  console.log("PASS Current signature and older signed revision on the existing member product page");
  for (const [path, expected] of [
    ["/orders", "WS-1042"],
    ["/samples", "Brushed steel milk jug"],
  ]) {
    await page.goto(origin + path, { waitUntil: "networkidle" });
    const history = await page.locator("body").innerText();
    assert.ok(history.includes(expected), path);
    assert.doesNotMatch(history, /DEMO-|OTHER-USER|Private staff notes|PRIVATE-SHELF/);
  }
  const writes = [];
  page.on("request", (r) => {
    if (r.method() !== "GET" && !(r.url() === origin + "/api/db" && r.postDataJSON().op === "me"))
      writes.push(r.url());
  });
  const link = (name) => page.getByRole("link", { name, exact: true });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const visible = (text) => page.getByText(text, { exact: true }).first().waitFor({ state: "visible" });
  await page.goto(origin + "/member-preview");
  await visible("1–12 of 360 products");
  await capture("catalogue");
  await button("Next →").click();
  await visible("13–24 of 360 products");
  await page.getByRole("combobox", { name: "Category" }).selectOption("C40");
  await visible("1–9 of 9 products");
  await page.getByLabel("With samples").check();
  await visible("360 samples");
  await visible("1–1 of 1 products");
  await button("Clear filters").click();
  await page.getByRole("searchbox").fill("Nonexistent");
  await visible("Try a different search or clear the filters.");
  await page.getByRole("searchbox").fill("brushed P1");
  await visible("1–1 of 1 products");
  await link("Brushed steel milk jug").click();
  await visible("Brisbane · Forest");
  await visible("R2 · signed 2 Apr 2025");
  await capture("listing");
  await button("Save Brushed steel milk jug to shortlist").click();
  await link("Supplier S1 and visit checks →").click();
  await visible("Own quality control before packing");
  await capture("profile");
  await link("My shortlist (1) →").click();
  await visible("1 saved");
  await capture("shortlist");
  await link("Brushed steel milk jug").click();
  await button("Compare Brushed steel milk jug P1").click();
  await link("← Catalogue").click();
  await visible("1–1 of 1 products");
  await button("Clear filters").click();
  const add = page.locator('button[aria-pressed="false"]');
  for (let i = 0; i < 3; i++) await add.first().click();
  assert.equal(await add.first().isDisabled(), true);
  await link("Compare (4)").click();
  await visible("4 of 4 selected for this session");
  await capture("comparison");
  await button("Remove Cotton kitchen apron").click();
  await visible("3 of 4 selected for this session");
  await button("Clear comparison").click();
  await visible("0 of 4 selected for this session");
  await link("My account").click();
  await visible("Annual");
  await visible("The Brisbane arrival estimate has passed.");
  await visible("1 awaiting a decision · 1 overdue");
  await capture("account");
  await link("Order WS-1042 →").click();
  await visible("At sea");
  await exerciseOrders(page, capture, { link, visible, button });
  await link("Catalogue").click();
  await link("My shortlist (0) →").click();
  await visible("0 saved");
  await link("My samples").click();
  await visible("Test carrier · LOCAL-123");
  await capture("samples");
  await page.getByLabel("Awaiting my decision").check();
  await visible("1 request");
  assert.equal(await page.getByText("Requested", { exact: true }).count(), 0);
  await page.context().setOffline(true);
  await visible("You’re offline. Reconnect to check the catalogue.");
  assert.equal(await page.getByText("Test carrier · LOCAL-123").count(), 0);
  await page.context().setOffline(false);
  await visible("Test carrier · LOCAL-123");
  identity.unavailable = true;
  await button("Refresh").click();
  await visible("We couldn’t refresh your catalogue. Try again.");
  assert.equal(await page.getByText("Test carrier · LOCAL-123").count(), 0);
  identity.unavailable = false;
  await button("Reload").click();
  await visible("Test carrier · LOCAL-123");
  const other = await page.context().newPage();
  await other.goto(origin + "/manifest.webmanifest");
  await other.evaluate(() => localStorage.removeItem("wholesale-auth"));
  await page.getByRole("alert").waitFor();
  assert.equal(await page.getByText("Test carrier · LOCAL-123").count(), 0);
  assert.deepEqual(writes, []);
  console.log(
    "PASS built member preview · 40 categories, 120 suppliers, 360 products, 360 matching units, shortlist, supplier checks, account, 114 orders, shipment isolation, comparison, history, offline and outage recovery, cross-tab sign-out",
  );
}
