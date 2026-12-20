import test from "node:test";
import assert from "node:assert/strict";
import { planDocument, cashScenario, recommendation } from "../../expansion/planning.js";
import { purchaseSummary } from "../../expansion/portfolio.js";

const example = { quantity: 100, sold: 80, landed: "8.37", price: "15.00", selling: "1.30", setup: "10" };
test("a scenario covers the entire purchase, rounds break-even up and values no unsold units", () => {
  assert.deepEqual(cashScenario(example), {
    opening: 84700,
    revenue: 120000,
    selling: 10400,
    net: 24900,
    unsold: 20,
    breakEven: 62,
  });
  assert.equal(cashScenario({ ...example, sold: 0 }).net, -84700);
  assert.equal(cashScenario({ ...example, price: "1.30" }).breakEven, null);
  assert.equal(cashScenario({ ...example, price: "1.31" }).breakEven, null);
  assert.equal(cashScenario({ ...example, landed: "0", setup: "0" }).breakEven, 0);
});
test("buyer assumptions need explicit cents, sensible quantities and optional complete date ranges", () => {
  const valid = (x) => planDocument.safeParse({ scenarios: [{ ...example, ...x }], brief: null }).success;
  assert.ok(valid({}));
  for (const v of ["", "1.201", "-10", "1e3", "9999999", null, 0]) assert.ok(!valid({ landed: v }));
  for (const sold of [-1, 101, 0.5]) assert.ok(!valid({ sold }));
  const brief = {
    kind: "odm",
    minimum: null,
    requirements: "Custom design",
    rights: null,
    design: null,
    confidentiality: null,
    from: "2027-02-01",
    until: "2027-01-01",
  };
  assert.equal(planDocument.safeParse({ scenarios: [], brief }).success, false);
  assert.ok(planDocument.safeParse({ scenarios: [], brief: { ...brief, until: "2027-04-01" } }).success);
  assert.equal(planDocument.safeParse({ scenarios: [], brief: null }).success, false);
});
test("restock and rotation proposals cannot conceal a quantity or a negative response time", () => {
  const draft = {
    cycle: "seasonal",
    intent: "restock",
    quantity: 20,
    reason: "Restock ahead of peak",
    contact: null,
  };
  const valid = (patch) => recommendation.safeParse({ ...draft, ...patch }).success;
  assert.ok(valid({}));
  assert.ok(!valid({ intent: "rotate" }));
  assert.ok(!valid({ quantity: null }));
  assert.ok(
    !valid({
      contact: {
        reference: "TEST",
        contacted: "2026-01-05",
        responded: "2026-01-04",
        offer: null,
        terms: null,
      },
    }),
  );
});
test("transfers count opening costs once, with a separate QC quantity and unknowns preserved", () => {
  const root = {
    code: "BNE-P",
    hub: "BNE",
    stage: "passed",
    ready: 25,
    moved: 10,
    free: 1,
    held: 0,
    incoming: 0,
    available: 15,
    master: 1,
    samples: 1,
    costs: {
      master: 100,
      sample: 100,
      ready: 100,
      freight: 300,
      duty: 0,
      gst: 0,
      storage: 0,
      other: 0,
      wholesale: 200,
    },
  };
  const child = {
    ...root,
    code: "SYD-C",
    purchase_batch: root.code,
    hub: "SYD",
    ready: 10,
    moved: 0,
    free: 0,
    stage: "qc",
    available: 0,
  };
  const result = purchaseSummary([child, root]);
  assert.equal(result.cash, 3000);
  assert.equal(result.margin, 40);
  assert.equal(result.available, 15);
  assert.equal(
    result.positions.reduce((n, p) => n + p.quantity, 0),
    25,
  );
  for (const costs of [{}, { ...root.costs, gst: null }])
    assert.equal(purchaseSummary([{ ...root, costs }]).cash, null);
});
