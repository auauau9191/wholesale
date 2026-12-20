import test from "node:test";
import assert from "node:assert/strict";
import { priceOffer, invoiceDifferences } from "../../pilot/quote.js";
import { fixture, domestic } from "./pilot-fixtures.mjs";
const now = Date.now();

test("1,000 demo jugs reconcile shipment, direct charges and the two payment schedules in cents", () => {
  const row = fixture(now);
  const q = priceOffer(row, now);
  assert.deepEqual(q.issues, []);
  assert.deepEqual([q.goods, q.cash, q.perUnit, q.payable, q.direct], [418500, 573150, 573, 465500, 107650]);
  assert.equal(q.deposit + q.balance, q.payable);
  assert.equal(q.commission, 20925);
  assert.equal(q.supplierDeposit + q.supplierBalance + q.commission, q.goods);
  assert.equal(q.cash, q.payable + q.direct);
  row.terms.credit = { review: "TEST", cents: 44650 };
  assert.equal(priceOffer(row, now).afterCredit, 528500);
  row.terms.charges.duty.cents = null;
  const missing = priceOffer(row, now);
  assert.ok(missing.issues.includes("missing"));
  assert.equal(missing.cash, null);
  assert.equal(missing.perUnit, null);
});
test("MOQ, increment, tier boundaries and FX precision use the versioned price list", () => {
  for (const [quantity, expected] of [
    [299, null],
    [300, 135000],
    [1000, 418500],
    [3000, 1200000],
  ]) {
    const row = fixture(now);
    row.quantity = quantity;
    row.terms.deposit = 50000;
    row.terms.freight.lane.quantity = row.terms.freight.benchmark.lane.quantity = quantity;
    const q = priceOffer(row, now);
    assert.equal(q.goods, expected);
    assert.equal(q.issues.includes("quantity"), quantity === 299);
  }
  const row = fixture(now);
  row.terms.tiers[1].to = 3000;
  row.quantity = 3000;
  assert.ok(priceOffer(row, now).issues.includes("tier"));
  row.quantity = 1050;
  assert.ok(priceOffer(row, now).issues.includes("quantity"));
  row.quantity = 1000;
  row.terms.tiers[1].unitMicros = 4185005;
  assert.equal(priceOffer(row, now).goods, 418501);
});
test("contract benchmark needs the same load, terms and route, any excess needs review", () => {
  const row = fixture(now);
  const f = row.terms.freight;
  Object.assign(f.benchmark, { minimum: 200000, average: 250000, ceiling: 275000, contract: 230000 });
  row.terms.charges.freight.cents = 320000;
  assert.equal(priceOffer(row, now).excess, 45000);
  assert.deepEqual(priceOffer(row, now).issues, ["limit"]);
  assert.deepEqual(priceOffer(row, now, true).issues, []);
  f.benchmark.lane.equipment = "40ft";
  assert.ok(priceOffer(row, now, true).issues.includes("lane"));
  assert.ok(priceOffer(fixture(now), now + 3600001, true).issues.includes("customs"));
});
test("reject a changed payee, duplicate cost, unapproved fee or double-counted import on a local invoice", () => {
  const row = fixture(now);
  const q = priceOffer(row, now);
  assert.deepEqual(invoiceDifferences(q, [...q.lines].reverse()), []);
  const shifted = structuredClone(q.lines);
  shifted[0].payee = "direct";
  assert.deepEqual(invoiceDifferences(q, shifted), [{ key: "goods", reason: "changedPayee" }]);
  assert.deepEqual(invoiceDifferences(q, [...q.lines, q.lines[0]]), [
    { key: "goods", reason: "repeatedLine" },
  ]);
  assert.deepEqual(invoiceDifferences(q, q.lines.slice(1)), [{ key: "goods", reason: "missingLine" }]);
  assert.deepEqual(invoiceDifferences(q, [...q.lines, { key: "other" }]), [{ reason: "extraLine" }]);
  const changed = structuredClone(q.lines);
  changed[0].cents += 1;
  assert.deepEqual(invoiceDifferences(q, changed), [
    { key: "goods", reason: "changedAmount", expected: 418500, actual: 418501 },
  ]);
  row.terms.buyerFee = 25000;
  assert.throws(() => priceOffer(row, now));
  const local = domestic("BNE-001");
  assert.equal(priceOffer(local, Date.now()).cash, 2000);
  local.terms.charges.gst = { payee: "direct", cents: 100 };
  assert.ok(priceOffer(local, Date.now()).issues.includes("localTerms"));
});
