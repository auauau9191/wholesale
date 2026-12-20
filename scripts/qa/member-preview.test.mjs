import assert from "node:assert/strict";
import test from "node:test";
import { memberOrders } from "../../src/lib/memberOrders.server.js";
import { memberPreview, memberPreviewResponse } from "../../src/lib/memberPreview.server.js";

const day = "2026-12-20";
const product = {
  product_id: "P1",
  name: "Jug",
  category_code: "CC",
  supplier_code: "S1",
  status: "live",
  colours: [{ name: "Blue" }],
  current_spec_revision: "R2",
  price_tiers: ["PRIVATE"],
};
const spec = {
  product_id: "P1",
  revision: "R2",
  signed_date: "2026-01-30",
  document_url: "https://example.test/PRIVATE",
  status: "signed",
  materials: "Steel",
};
const unit = {
  product_id: "P1",
  unit_id: "PRIVATE",
  revision: "R2",
  colour: "Blue",
  status: "in_stock",
  qc_result: "match",
  is_master: false,
  qc_checked_on: day,
  hub_code: "BNE",
};
function fixture() {
  const user = { id: "viewer", email: "me@example.test", membership_active: true };
  const tables = {
    MemberProfile: [{ user_email: user.email, payment_status: "settled", status: "active", paid_until: day }],
    Category: [{ code: "CC", name: "Cafe", is_live: true }],
    Supplier: [
      { supplier_code: "S1", category_codes: ["CC"], pipeline_stage: "live", payout_account_ref: "PRIVATE" },
    ],
    Hub: [
      { hub_code: "BNE", is_active: true },
      { hub_code: "SYD", is_active: false },
    ],
    Product: [{ ...product }],
    SpecRevision: [{ ...spec }],
    SampleUnit: [{ ...unit }],
    SampleRequest: [],
    Order: [],
  };
  const reads = [];
  const entities = Object.fromEntries(
    Object.keys(tables).map((key) => [
      key,
      {
        filter: async (query, { limit, cursor }) => {
          reads.push(key);
          const rows = tables[key].filter((row) =>
            Object.entries(query).every(([k, v]) => ({ is_demo: false, ...row })[k] === v),
          );
          const start = Number(cursor || 0);
          return {
            items: rows.slice(start, start + limit),
            next_cursor: String(start + limit),
            has_more: start + limit < rows.length,
          };
        },
      },
    ]),
  );
  const db = { auth: { me: async () => user }, entities };
  return { db, user, tables, reads, load: () => memberPreview(db, day) };
}

test("preview is off by default, authenticates before reading and never returns private errors", async () => {
  let opened = false;
  const off = await memberPreviewResponse(false, () => {
    opened = true;
  });
  assert.equal(off.status, 404);
  assert.equal(opened, false);
  for (const status of [401, 403, 500]) {
    const response = await memberPreviewResponse(true, () => ({
      auth: {
        me() {
          throw Object.assign(new Error("PRIVATE"), { status });
        },
      },
    }));
    assert.equal(response.status, status === 500 ? 503 : status);
    assert.equal(response.headers.get("vary"), "Authorization");
    assert.match(response.headers.get("cache-control"), /no-store/);
    assert.equal(await response.json(), null);
  }
});

test("inactive, expired, malformed and ambiguous memberships cannot read any products", async () => {
  for (const patch of [
    { status: "on_hold" },
    { payment_status: "pending" },
    { paid_until: "2026-12-19" },
    { paid_until: "2027-02-29" },
    { paid_until: "" },
    { user_email: "other@example.test" },
  ]) {
    const { tables, load, reads } = fixture();
    Object.assign(tables.MemberProfile[0], patch);
    await assert.rejects(load, { status: 403 });
    assert.deepEqual(reads, ["MemberProfile"]);
  }
  const { user, tables, load, reads } = fixture();
  user.membership_active = false;
  await assert.rejects(load, { status: 403 });
  assert.deepEqual(reads, []);
  user.membership_active = true;
  tables.MemberProfile.push({ ...tables.MemberProfile[0] });
  await assert.rejects(load, { status: 403 });
});

test("only an unambiguous live supplier, category and product match appears", async () => {
  for (const [name, patch] of [
    ["Supplier", { category_codes: ["other"] }],
    ["Supplier", { pipeline_stage: "paused" }],
    ["Category", { is_live: false }],
    ["Product", { status: "draft" }],
    ["Product", { is_demo: true }],
    ["Product", { name: "" }],
  ]) {
    const { tables, load } = fixture();
    Object.assign(tables[name][0], patch);
    assert.deepEqual((await load()).products, []);
  }
  for (const name of ["Supplier", "Category", "Product"]) {
    const { tables, load } = fixture();
    tables[name].push(tables[name][0], tables[name][0]);
    assert.deepEqual((await load()).products, []);
  }
});

test("never infer a signed spec or available unit from a code or a different revision", async () => {
  for (const rows of [
    [],
    [spec, spec],
    ...[
      { revision: "R1" },
      { product_id: "P2" },
      { signed_date: "2026-12-21" },
      { signed_date: "2026-02-29" },
      { signed_date: null },
      { document_url: "" },
      { document_url: "javascript:void(0)" },
      { document_url: "https://example.test" },
      { status: "draft" },
      { is_demo: true },
    ].map((patch) => [{ ...spec, ...patch }]),
  ]) {
    const { tables, load } = fixture();
    tables.SpecRevision = rows;
    const [item] = (await load()).products;
    assert.equal(item.spec, null);
    assert.equal(item.samples, 0);
    assert.deepEqual(item.availability, []);
  }
});

test("ambiguous tags, wrong variants, masters, holds and missing QC evidence are excluded across pages", async () => {
  const { tables, load } = fixture();
  tables.SampleUnit = Array.from({ length: 202 }, (_, i) => ({ ...unit, unit_id: "U" + i }));
  tables.SampleUnit.push({ ...unit, unit_id: "U0", status: "reserved" });
  for (const patch of [
    { unit_id: " " },
    { is_master: true },
    { is_master: null },
    { is_demo: true },
    { revision: "R3" },
    { colour: "Red" },
    { status: "qc_hold" },
    { status: "reserved" },
    { product_id: "P2" },
    { qc_result: "mismatch" },
    { qc_checked_on: null },
    { qc_checked_on: "2027-01-01" },
    { hub_code: "SYD" },
    { hub_code: "CLOSED" },
  ]) {
    tables.SampleUnit.push({ ...unit, unit_id: "bad" + tables.SampleUnit.length, ...patch });
  }
  const data = await load();
  assert.equal(data.products[0].samples, 201);
  assert.deepEqual(data.products[0].availability, [{ hub: "BNE", colour: "Blue", count: 201 }]);
  assert.equal(data.products[0].spec.materials, "Steel");
  assert.doesNotMatch(
    JSON.stringify(data),
    /PRIVATE|example.test|price_tiers|document_url|payout_account_ref/,
  );
  tables.Hub.push({ ...tables.Hub[0], is_active: false });
  assert.equal((await load()).products[0].samples, 0);
});

test("sample history stays bound to the buyer and demo partition, including archived products", async () => {
  const { tables, user, load } = fixture();
  const row = {
    user_email: user.email,
    request_no: "Q1",
    product_id: "P1",
    status: "delivered",
    decision_due: "2026-12-19",
    decision_notes: "PRIVATE",
  };
  tables.SampleRequest = [
    row,
    { ...row, user_email: "other@example.test", request_no: "PRIVATE" },
    { ...row, is_demo: true, request_no: "DEMO" },
    { ...row, status: "cancelled", tracking_number: "PRIVATE", decision: "approve", product_id: "P0" },
    { ...row, status: "decided", decision: "change" },
  ];
  const { requests } = await load();
  assert.equal(requests.length, 3);
  assert.equal(requests[0].awaiting, true);
  assert.equal(requests[0].overdue, true);
  assert.equal(requests[1].name, null);
  assert.equal(requests[1].status, "Cancelled");
  assert.equal(requests[1].due, null);
  assert.equal(requests[2].status, "Changes requested");
  assert.doesNotMatch(JSON.stringify(requests), /PRIVATE|example.test/);
  tables.MemberProfile[0].is_demo = true;
  const demo = await load();
  assert.deepEqual(demo.products, []);
  assert.deepEqual(
    demo.requests.map((r) => r.number),
    ["DEMO"],
  );
});

const orderTime = "2026-12-20T12:00:00.000Z";
function orderFixture() {
  const f = fixture();
  const order = {
    id: "internal",
    order_no: "WS-1",
    user_email: f.user.email,
    is_demo: false,
    product_id: "P1",
    status: "shipped",
    delivery_route: "via_SYD",
    container_no: "CNT-9",
    quantity: 500,
    created_date: "2026-10-21T08:30:00Z",
    spec_revision: "R1",
    approved_unit_id: "PRIVATE",
    total_aud: 1000,
    inspection_report_url: "https://example.test/PRIVATE",
    timeline: [],
  };
  const leg = {
    id: order.id,
    order_no: order.order_no,
    delivery_route: order.delivery_route,
    container_no: order.container_no,
    eta: "2026-12-22",
    etd: "2026-12-15",
    status: "at_sea",
    notes: "PRIVATE",
  };
  f.tables.Order.push(order);
  const calls = [];
  f.db.memberFreight = async (demo, ids) => {
    calls.push({ demo, ids });
    return [leg];
  };
  return { ...f, order, leg, calls, history: () => memberOrders(f.db, f.user, false, orderTime) };
}

test("order data is requested separately and has the same membership and demo boundary", async () => {
  const { order, db, reads, tables, user, calls, load } = orderFixture();
  tables.Order.push(
    { ...order, user_email: "someone@example.test", order_no: "PRIVATE" },
    { ...order, is_demo: true, order_no: "PRIVATE" },
  );
  assert.equal((await load()).orders, undefined);
  assert.ok(!reads.includes("Order"));
  const response = await memberPreview(db, day, "orders");
  assert.equal(response.orders.length, 1);
  assert.equal(response.orders[0].revision, "R1");
  assert.deepEqual(calls, [{ demo: false, ids: ["internal"] }]);
  assert.doesNotMatch(
    JSON.stringify(response),
    /PRIVATE|internal|example.test|total_aud|unit_id|inspection_report/,
  );
  user.membership_active = false;
  await assert.rejects(() => memberPreview(db, day, "orders"), { status: 403 });
  assert.equal(calls.length, 1);
});

test("all order pages are read and duplicate or absent references cannot link a shipment", async () => {
  const { history, order, calls, tables } = orderFixture();
  for (let i = 0; i < 201; i++)
    tables.Order.push({ ...order, id: "id" + i, order_no: "WS-" + (i + 2), status: "delivered" });
  tables.Order.push({ ...order, order_no: " WS-1 " }, { ...order, order_no: "" });
  const { orders } = await history();
  assert.equal(orders.length, 204);
  assert.equal(orders.filter((o) => !o.unique).length, 3);
  assert.ok(orders.every((o) => !o.shipment));
  assert.deepEqual(calls, []);
});

test("timeline keeps both failed checks in date order with no notes, false delivery or invented refund", async () => {
  const { order, history } = orderFixture();
  order.status = "cancelled";
  order.timeline = [
    { at: "2026-12-20T11:00:00Z", status: "cancelled", note: "refund deposit" },
    { at: "2026-12-19", status: "inspection_failed", note: "PRIVATE" },
    { at: "2026-12-18T10:30:00+11:00", status: "inspection_failed" },
    { at: "2026-04-31", status: "inspection_passed" },
    { at: "2026-12-19", status: "delivered" },
    { at: "2026-12-21", status: "balance_received" },
    { at: "2026-12-19", status: "PRIVATE" },
    null,
  ];
  const [item] = (await history()).orders;
  assert.deepEqual(
    item.timeline.map((e) => e.label),
    ["Inspection failed", "Inspection failed", "Cancelled"],
  );
  assert.equal(item.timeline[0].at, "2026-12-17T23:30:00.000Z");
  assert.equal(item.shipment, null);
  assert.doesNotMatch(JSON.stringify(item), /PRIVATE|refund|CNT-9/);
});

test("only the exact dispatched hub order receives a shipment, including after reference or route changes", async () => {
  for (const patch of [
    { delivery_route: "direct" },
    { delivery_route: "via_BNE" },
    { status: "cancelled" },
    { status: "delivered" },
    { status: "inspection_failed" },
    { status: "__proto__" },
    { container_no: "changed" },
    { order_no: "WS-2" },
  ]) {
    const { order, history } = orderFixture();
    Object.assign(order, patch);
    assert.equal((await history()).orders[0].shipment, null);
  }
});

test("bookings and late estimates cannot mark arrival, clearance or customer delivery", async () => {
  const { leg, history } = orderFixture();
  const read = async () => (await history()).orders[0];
  leg.status = "booked";
  assert.equal((await read()).shipment.etd, leg.etd);
  leg.status = "at_sea";
  leg.eta = "2026-12-19";
  assert.equal((await read()).shipment.estimatePassed, true);
  assert.equal((await read()).shipment.etd, null);
  leg.eta = "2026-12-10";
  assert.equal((await read()).shipment.eta, null);
  leg.eta = "2026-12-29";
  for (const status of ["arrived", "cleared", "unpacked"]) {
    leg.status = status;
    const item = await read();
    assert.equal(item.shipment.eta, null);
    assert.equal(item.shipment.hub, "Sydney");
    assert.equal(item.label, "Shipped");
  }
  leg.status = "delivered";
  assert.equal((await read()).shipment, null);
});

test("freight outage hides estimates but authentication failures fail the whole read", async () => {
  const { db, history } = orderFixture();
  db.memberFreight = async () => {
    throw new Error("PRIVATE");
  };
  const data = await history();
  assert.equal(data.trackingUnavailable, true);
  assert.equal(data.orders[0].shipment, null);
  assert.equal(data.orders[0].label, "Shipped");
  db.memberFreight = async () => {
    throw Object.assign(new Error("PRIVATE"), { status: 403 });
  };
  await assert.rejects(history, { status: 403 });
});

test("dated supplier checklist and membership summaries omit unrecognised notes and private account fields", async () => {
  const { tables, load } = fixture();
  const [s] = tables.Supplier;
  s.checks_passed = ["Agreed to the visit and the film", "PRIVATE", "Agreed to the visit and the film"];
  s.video_url = "https://example.test/PRIVATE";
  s.filmed_date = "2026-11-11";
  Object.assign(tables.MemberProfile[0], { plan: "annual", phone: "PRIVATE", abn: "PRIVATE" });
  const missing = await load();
  assert.deepEqual(missing.suppliers[0].checks, []);
  assert.equal(missing.suppliers[0].filmed, null);
  s.visit_date = "2026-11-01";
  const valid = await load();
  assert.deepEqual(valid.suppliers[0].checks, ["Agreed to the visit and the film"]);
  assert.equal(valid.suppliers[0].filmed, "2026-11-11");
  assert.deepEqual(valid.account, { plan: "Annual", paidUntil: day });
  assert.doesNotMatch(JSON.stringify(valid), /PRIVATE|example.test/);
});
