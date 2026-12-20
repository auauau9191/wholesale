import assert from "node:assert/strict";

// Synthetic identities served only by the member fixture's loopback server.
export async function publicExample(insert) {
  const product_id = "PC-CN014-0087",
    supplier_code = "CN014",
    category_code = "PC";
  const demo = (type, record) => insert(type, [{ ...record, is_demo: true }]);
  await demo("AppSettings", { id: "demo-settings" });
  await demo("Category", { code: category_code, name: "Cases", is_live: true });
  await demo("Supplier", {
    supplier_code,
    pipeline_stage: "live",
    supplier_type: "factory",
    city: "Shenzhen",
    production_lines: 3,
    staff_count: 80,
    verification_score: 86,
    category_codes: [category_code],
    visit_date: "2025-01-01",
    checks_passed: ["Private staff notes"],
    contact_email: "private@example.test",
    filmed_date: "2025-02-02",
    video_chapters: [{ title: "PRIVATE" }],
  });
  await demo("Product", {
    product_id,
    supplier_code,
    category_code,
    status: "live",
    name: "Example phone case",
    moq: 500,
    price_tiers: [{ min_qty: 500, fob_usd: 1 }],
    current_spec_revision: "R2",
  });
  await demo("SpecRevision", {
    product_id,
    revision: "R2",
    status: "signed",
    signed_date: "2025-02-18",
    materials: "PRIVATE unsupported signature",
  });
  await demo("SampleUnit", {
    product_id,
    unit_id: "PRIVATE-UNIT",
    shelf_location: "PRIVATE-SHELF",
    status: "reserved",
    is_master: false,
    revision: "R2",
  });
}

export async function accessFixture(db, user) {
  await db.query(`insert into public.users (id,email,auth_id,role,hub_code,membership_active)
      values ('legacy','legacy@example.test',null,'user',null,true),
             ('staff','staff@example.test','auth-staff','admin',null,false),
             ('desk','desk@example.test','auth-desk','user','BNE',false)`);
  const actors = new Map();
  const add = (name, email, id = "auth-" + name) =>
    actors.set("Bearer " + name, {
      id,
      email,
      email_confirmed_at: "2026-01-01T00:00:00Z",
    });
  actors.set("Bearer local-test", { id: "auth-test", email: user.email });
  actors.set("Bearer pending", { id: "auth-pending", email: "legacy@example.test" });
  add("changed", "other@example.test", "auth-test");
  add("first", "legacy@example.test");
  add("second", "legacy@example.test");
  add("new", "NEW@example.test");
  add("staff", "staff@example.test");
  add("desk", "desk@example.test");
  return actors;
}

export async function verifyAccess(origin) {
  assert.equal(new URL(origin).hostname, "127.0.0.1");
  const home = await fetch(origin + "/", { redirect: "error" });
  assert.equal(home.status, 200);
  const html = await home.text();
  assert.match(html, /Example phone case/);
  assert.doesNotMatch(html, /PRIVATE|Private staff notes|private@example\.test/);
  const send = async (token, body = { op: "me" }) => {
    const headers = { "content-type": "application/json" };
    if (token) headers.authorization = "Bearer " + token;
    const response = await fetch(origin + "/api/db", {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      redirect: "error",
    });
    assert.match(response.headers.get("cache-control"), /private, no-store/);
    assert.match(response.headers.get("vary"), /Authorization/i);
    const json = await response.json();
    if (!response.ok) assert.deepEqual(Object.keys(json), ["message"]);
    return { status: response.status, data: json.data };
  };
  const request = async (token, body, status = 200) => {
    const result = await send(token, body);
    assert.equal(result.status, status, JSON.stringify([token, body?.entity, body?.op, result.status]));
    return result.data;
  };
  await request(null, undefined, 401);
  await request("pending", undefined, 403);
  await request("changed", undefined, 403);
  const claims = await Promise.all(["first", "second"].map((token) => send(token)));
  assert.deepEqual(claims.map((c) => c.status).sort(), [200, 403]);
  const linked = claims.find((c) => c.status === 200).data;
  assert.equal(linked.id, "legacy");
  assert.equal(linked.membership_active, true);
  await request(claims[0].status === 403 ? "first" : "second", undefined, 403);
  const fresh = await request("new");
  assert.ok(fresh.id);
  assert.equal(fresh.email, "new@example.test");
  assert.equal((await request("new")).id, fresh.id);
  assert.equal(fresh.role, "user");
  assert.equal(fresh.membership_active, false);
  assert.ok(!("auth_id" in fresh));
  const buyer = (body, status) => request("local-test", body, status);
  for (const patch of [
    { membership_active: true },
    { hub_code: "ALL" },
    { role: "admin" },
    { email: "changed@example.test" },
    { auth_id: "other" },
    { admin_locale: "xx" },
  ]) {
    await buyer({ op: "updateMe", args: [patch] }, 403);
    await buyer({ op: "update", entity: "User", args: ["test", patch] }, 403);
  }
  const preferences = await request("new", {
    op: "updateMe",
    args: [{ admin_locale: "tr", full_name: "Test buyer" }],
  });
  assert.equal(preferences.admin_locale, "tr");
  assert.equal(preferences.full_name, "Test buyer");
  const filter = (entity, q, sort = "id") => ({ entity, op: "filter", args: [q, { limit: 5, sort }] });
  assert.equal((await request("new", filter("Product", {}))).items.length, 0);
  await buyer(filter("Supplier", { $or: [{ contact_email: "private@example.test" }] }), 403);
  await buyer(filter("SampleUnit", {}, "-shelf_location"), 403);
  const units = filter("SampleUnit", { product_id: "P1" });
  const [unit] = (await buyer(units)).items;
  assert.equal(unit.hub_code, "BNE");
  assert.doesNotMatch(JSON.stringify(unit), /unit_id|qc_|shelf|PRIVATE/);
  assert.equal((await request("desk", units)).items[0].shelf_location, "PRIVATE-SHELF");
  const suppliers = filter("Supplier", { supplier_code: "S1" });
  const [supplier] = (await buyer(suppliers)).items;
  assert.equal(supplier.checks_passed.length, 2);
  assert.doesNotMatch(JSON.stringify(supplier), /example\.test|Private staff notes|video_url/);
  assert.equal((await request("staff", suppliers)).items[0].contact_email, "private@example.test");
  assert.deepEqual((await buyer(filter("SpecRevision", { product_id: "P1" }))).items, []);
  assert.equal(
    (await request("staff", filter("SpecRevision", { product_id: "P1" }))).items[0].signed_date,
    "2025-04-02",
  );
  const [order] = (await buyer(filter("Order", { order_no: "WS-1042" }))).items;
  assert.equal(order.timeline.length, 8);
  assert.doesNotMatch(JSON.stringify(order), /inspection_report_url|note|commission/);
  assert.equal((await buyer(filter("Order", { order_no: "OTHER-USER" }))).items.length, 0);
  const demoOrders = filter("Order", { order_no: "DEMO-ORDER" });
  const [fixture] = (await request("staff", demoOrders)).items;
  assert.equal(fixture.is_demo, true);
  assert.deepEqual((await buyer(demoOrders)).items, []);
  await buyer({ op: "get", entity: "Order", args: [fixture.id] }, 404);
  const mine = await buyer({ op: "list", entity: "SampleRequest", args: [{ limit: 5 }] });
  assert.equal(mine.items.length, 2);
  assert.ok(mine.items.every((row) => !row.is_demo && row.user_email === "buyer@example.test"));
  console.log("PASS Sign-in, account links, browser access and staff boundaries");
}
