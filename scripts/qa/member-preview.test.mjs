import assert from "node:assert/strict";
import test from "node:test";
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
