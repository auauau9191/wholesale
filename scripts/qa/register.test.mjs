import test from "node:test";
import assert from "node:assert/strict";
import { identity, progress } from "../../field/register.js";
const accepted = (supplier, category, models) => ({
  status: "accepted",
  supplier,
  body: { products: models.map((model) => ({ model, category })) },
});
test("registration spacing, full-width inputs, and preserved legal distinctions", () => {
  assert.deepEqual(identity({ legal: "  公司 Ａ ", registration: " ＣＮ-123 4 " }), {
    name: "公司A",
    number: "CN1234",
  });
  assert.equal(identity({ legal: "公司" }), null);
  assert.equal(identity({ legal: "", registration: "TEST" }), null);
  assert.equal(identity({ legal: "Company", registration: "---" }), null);
});
test("40 categories, 120 suppliers and 360 products with repeat visits and multiple categories", () => {
  const visits = Array.from({ length: 120 }, (_, i) =>
    accepted("S-" + i, "Category " + Math.floor(i / 3), ["A", "B", "C"]),
  );
  const a = progress(visits);
  assert.equal(a.covered, 40);
  assert.equal(a.selected, 120);
  assert.equal(a.suppliers, 120);
  assert.equal(a.products, 360);
  assert.equal(a.categories.length, 40);
  assert.ok(a.categories.every((c) => c.products === 9 && c.qualified === 3 && c.covered));
  const b = progress([
    ...visits,
    accepted("S-0", "  category   0 ", ["ａ", "b", "C"]),
    accepted("S-0", "Category 1", ["D"]),
  ]);
  assert.equal(b.products, 361);
  assert.equal(b.repeated, 3);
  assert.equal(b.suppliers, 120);
  assert.equal(b.categories.find((c) => c.name === "Category 1").suppliers, 4);
  assert.equal(b.covered, 40);
});
test("empty, unreviewed, unlinked and ambiguous records cannot inflate totals", () => {
  const a = progress([
    accepted("S-1", "Milk", ["A", "B", "C", "D", "E"]),
    accepted("S-2", "Milk", ["A", "B", "C"]),
    accepted("S-3", "Milk", ["A", "B", ""]),
    accepted("S-3", "Other", ["A"]),
    accepted(null, "Any", ["D"]),
    ...["draft", "returned", "submitted"].map((status) => ({
      ...accepted("S-4", "Milk", ["A", "B", "C"]),
      status,
    })),
  ]);
  assert.equal(a.accepted, 5);
  assert.equal(a.unlinked, 1);
  assert.equal(a.suppliers, 3);
  assert.equal(a.ambiguous, 1);
  assert.equal(a.missing, 1);
  assert.equal(a.products, 9);
  assert.equal(a.categories[0].qualified, 2);
  assert.equal(a.covered, 0);
  assert.equal(progress([]).products, 0);
});
