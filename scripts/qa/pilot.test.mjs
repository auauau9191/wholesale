import test from "node:test";
import assert from "node:assert/strict";
import { priceOffer, invoiceDifferences } from "../../pilot/quote.js";
import { settlement, expectedProof } from "../../pilot/settlement.js";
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
test("a written offer expires with its earliest backing evidence and never borrows missing terms", () => {
  const row = fixture(now);
  const terms = row.terms.freight.conditions;
  terms.validUntil = new Date(now + 10000).toISOString();
  assert.equal(priceOffer(row, now).validUntil, terms.validUntil);
  assert.deepEqual(priceOffer(row, now + 10000).issues, ["agreement"]);
  delete row.terms.freight.conditions;
  assert.ok(priceOffer(row, now, true).issues.includes("agreement"));
  delete terms.insurance;
  row.terms.freight.conditions = terms;
  assert.throws(() => priceOffer(row, now));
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

test("split final payments cannot release supplier funds or shipping a cent early", () => {
  const q = priceOffer(fixture(now), now);
  const events = [];
  const state = (overrides = {}) =>
    settlement({
      quote: q,
      events,
      accepted: true,
      active: true,
      unmatched: 0,
      ...overrides,
    });
  const record = (action, cents, outcome) =>
    events.push({
      seq: events.length + 1,
      command: { action, outcome },
      result: { cents },
    });
  record("deposit", q.deposit - 1);
  assert.equal(expectedProof("deposit", state()), 1);
  assert.deepEqual(state().allowed.ops, []);
  assert.equal(state().scheduled, 0);
  record("deposit", 1);
  record("supplierDeposit", q.supplierDeposit - 1);
  record("manufacture");
  record("inspect", undefined, "pass");
  record("balance", q.balance - 1);
  assert.equal(state().remaining, 1);
  assert.deepEqual(state().allowed.finance, ["supplierDeposit", "balance"]);
  record("balance", 1);
  assert.deepEqual(state().allowed.finance, ["supplierDeposit"]);
  record("supplierDeposit", 1);
  assert.deepEqual(state().allowed.finance, ["supplierBalance"]);
  record("supplierBalance", q.supplierBalance - 1);
  assert.equal(state().scheduled, 1);
  assert.deepEqual(state().allowed.ops, []);
  record("supplierBalance", 1);
  assert.equal(state().scheduled, 0);
  assert.equal(state().sent + q.commission, q.goods);
  assert.deepEqual(state({ unmatched: 1 }).allowed.ops, []);
  assert.deepEqual(state({ disputes: 1 }).allowed.ops, []);
  assert.deepEqual(state().allowed.ops, ["ship"]);
});

test("a cancelled order stays open until the full refund and supplier recovery are matched", () => {
  const q = priceOffer(fixture(now), now);
  const events = [];
  const add = (action, cents) => events.push({ command: { action }, result: { cents } });
  const state = () => settlement({ quote: q, events, accepted: true, active: true, unmatched: 0 });
  add("deposit", q.deposit);
  add("supplierDeposit", q.supplierDeposit);
  add("cancel");
  add("rightsReview");
  add("refund", q.deposit - 1);
  add("recovery", q.supplierDeposit - 1);
  assert.equal(state().stage, "cancelling");
  assert.equal(state().recoveryDue, 1);
  assert.equal(state().refundDue, 1);
  add("refund", 1);
  assert.deepEqual(state().allowed.finance, ["recovery"]);
  add("recovery", 1);
  assert.equal(state().stage, "cancelled");
  assert.deepEqual(state().allowed.finance, []);
});
