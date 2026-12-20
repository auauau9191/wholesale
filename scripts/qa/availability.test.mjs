import test from "node:test";
import assert from "node:assert/strict";
import { runSampleChecks } from "../../src/lib/sample-checks.server.js";
import { checkEligibility } from "../../src/lib/samples.server.js";

function fixture() {
  const tables = {
    AppSettings: [{ sample_reorder_level: 0 }],
    Hub: ["BNE", "SYD"].map((hub_code) => ({
      hub_code,
      serves_states: hub_code === "BNE" ? ["QLD"] : [],
      is_active: true,
    })),
    Product: ["live", "sample_unavailable", "draft", "retired"].map((status, id) => ({
      id,
      product_id: "P" + id,
      status,
    })),
    SampleUnit: Array.from({ length: 211 }, () => ({
      status: "in_stock",
      product_id: "P0",
      hub_code: "BNE",
      is_master: true,
    })),
    SampleRequest: [],
    MemberProfile: [],
    CreditLedger: [],
  };
  const writes = [];
  const entities = Object.fromEntries(
    Object.keys(tables).map((key) => [
      key,
      {
        list: async () => tables[key],
        filter: async (query, { cursor, limit }) => {
          const start = Number(cursor || 0);
          const rows = tables[key].filter((row) =>
            Object.entries(query).every(([k, v]) => (v.$in ? v.$in.includes(row[k]) : v === row[k])),
          );
          return {
            items: rows.slice(start, start + limit),
            next_cursor: String(start + limit),
            has_more: start + limit < rows.length,
          };
        },
        update: async (id, patch) => {
          writes.push({ key, id, patch });
          Object.assign(tables[key][id], patch);
        },
      },
    ]),
  );
  return { db: { entities }, tables, writes };
}
const sample = { product_id: "P0", status: "in_stock", colour: "Blue", hub_code: "SYD", is_master: false };
test("the daily check never publishes or hides a listing and clears flags when stock returns", async () => {
  const { db, tables, writes } = fixture();
  const [live, held] = tables.Product;
  tables.SampleUnit.push({ ...sample, hub_code: "CLOSED" }, { ...sample, status: "qc_hold" });
  assert.equal((await runSampleChecks(db)).unavailable, 1);
  assert.deepEqual(live.stock_flags, ["low stock", "empty at BNE", "empty at SYD"]);
  assert.equal((await runSampleChecks(db)).flagged, 0);
  tables.SampleUnit.push(sample, { ...sample, product_id: "P1" });
  assert.equal((await runSampleChecks(db)).unavailable, 0);
  assert.deepEqual(live.stock_flags, ["empty at BNE"]);
  assert.equal(live.status, "live");
  assert.equal(held.status, "sample_unavailable");
  assert.ok(writes.every((w) => w.id < 2 && !("status" in w.patch)));
});
test("sample eligibility finds exact colours after row 200, honours holds and sees older open requests", async () => {
  const { db, tables } = fixture();
  const email = "buyer@example.test";
  tables.MemberProfile.push({
    user_email: email,
    status: "active",
    payment_status: "settled",
    paid_until: "2099-01-01",
    state: "QLD",
  });
  tables.SampleUnit.push({ ...sample, hub_code: "BNE", colour: "Red" }, sample);
  const ask = (colour) => checkEligibility(db, email, "P0", colour);
  assert.equal((await ask("Green")).result.eligible, false);
  assert.equal((await ask("Blue")).unit.hub_code, "SYD");
  assert.equal((await ask()).unit.hub_code, "BNE");
  tables.Product[0].status = "sample_unavailable";
  assert.equal((await ask("Blue")).result.eligible, false);
  tables.Product[0].status = "live";
  tables.SampleRequest.push(
    ...Array.from({ length: 100 }, () => ({ user_email: email, status: "cancelled" })),
    { user_email: email, status: "requested" },
  );
  assert.equal((await ask("Blue")).result.eligible, false);
});
