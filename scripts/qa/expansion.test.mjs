import test from "node:test";
import assert from "node:assert/strict";
import { catalogueRows, supplierRows } from "../../src/services/cataloguePages.js";
import { availability, demandSummary, research } from "../../expansion/insights.js";

test("catalogue pagination retains the live category query and respects an explicit total limit", async () => {
  const calls = [];
  const entity = {
    filter: async (query, options) => {
      calls.push({ query, options });
      return {
        items: Array.from({ length: options.limit }, (_, i) => ({ id: Number(options.cursor || 0) + i })),
        has_more: true,
        next_cursor: "100",
      };
    },
  };
  const rows = await supplierRows(entity, { categoryCode: "C40", limit: 120 });
  assert.equal(rows.length, 120);
  assert.equal(rows[119].id, 119);
  assert.deepEqual(
    calls.map((c) => c.options.limit),
    [100, 20],
  );
  assert.ok(calls.every((c) => c.query.category_codes === "C40" && c.query.pipeline_stage === "live"));
});
test("an incomplete or repeating cursor fails visibly rather than returning misleading counts", async () => {
  for (const cursor of [undefined, "100"])
    await assert.rejects(
      catalogueRows(
        { filter: async () => ({ items: [{ id: 1 }], has_more: true, next_cursor: cursor }) },
        {},
        "id",
      ),
      /page unavailable/,
    );
});
test("incoming stock, protected masters and sample requests grant no ready stock", () => {
  assert.deepEqual(
    availability({ ready: 0, samples: 0, incoming: 10, direct: true, request_sample: true, master: 1 }),
    ["direct", "request", "incoming"],
  );
  assert.deepEqual(availability({ ready: 1, samples: 1, incoming: 0 }), ["ready", "samples"]);
});
test("unmet demand is isolated from stock, with small groups and complements suppressed", () => {
  const counts = { requests: 30, served: 10, buyers: 30, served_buyers: 10, waiting_buyers: 20 };
  assert.deepEqual(demandSummary(counts), { requests: 30, served: 10, unmet: 20 });
  for (const key of ["served_buyers", "waiting_buyers", "buyers"])
    assert.equal(demandSummary({ ...counts, [key]: 4 }), null);
  assert.equal(demandSummary({ ...counts, served: 0, served_buyers: 0, waiting_buyers: 30 }).unmet, 30);
});
test("a single price does not establish a range and search counts stay independent", () => {
  const price = { purpose: "price", price_cents: 1700 };
  const trend = { purpose: "trend", current_week: 10, previous_week: 12 };
  assert.equal(research([price, trend]).range, null);
  const data = research([price, { ...price, price_cents: 1300 }, trend]);
  assert.deepEqual(data.range, { low: 1300, high: 1700 });
  assert.equal(data.trends[0].movement, "falling");
  assert.equal(research([{ ...trend, previous_week: 10 }]).trends[0].movement, "flat");
});
