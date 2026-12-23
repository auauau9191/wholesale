import test from "node:test";
import assert from "node:assert/strict";
import { reconcile } from "./warehouse-legacy.mjs";
import { normaliseBarcode, spacedBarcode } from "../../warehouse/barcodes.js";
import { estimate, investment, portfolio } from "../../warehouse/costs.js";

test("internal barcodes reject each single-digit error, pasted URLs, foreign prefixes and extra text", () => {
  const code = "9600000000000014";
  assert.equal(normaliseBarcode(spacedBarcode(code)), code);
  assert.equal(normaliseBarcode(" " + code + "\r\n"), code);
  for (let i = 0; i < code.length; i++) {
    const other = code.slice(0, i) + ((Number(code[i]) + 1) % 10) + code.slice(i + 1);
    assert.equal(normaliseBarcode(other), null);
  }
  for (const bad of [
    null,
    Number(code),
    code + "X",
    "https://example.test/" + code,
    "0000000000000000",
    "96000000000000",
    "96 00000000000014",
  ]) {
    assert.equal(normaliseBarcode(bad), null);
  }
});

test("legacy fixture review preserves both sides of each ID and grants no stock", () => {
  const { summary, rows } = reconcile();
  assert.deepEqual(
    [summary.imported, summary.demo, summary.distinctIds, summary.shared],
    [196, 196, 359, 33],
  );
  const d = summary.differences;
  assert.deepEqual([d.revision, d.colour, d.hub_code, d.is_master], [25, 16, 1, 0]);
  assert.deepEqual(summary.evidence.imported, { no_signed_revision: 188, missing_date_or_document: 8 });
  assert.equal(new Set(rows.flatMap((r) => [r.demo?.key, r.imported?.key]).filter(Boolean)).size, 392);
  assert.ok(rows.every((r) => r.disposition === "hold_for_review"));
  assert.doesNotMatch(JSON.stringify(rows), /created_by|condition_notes|document_url|qc_checked_by/);
});

const input = {
  master: 1,
  samples: 2,
  ready: 10,
  costs: {
    master: 500,
    sample: 450,
    ready: 400,
    freight: 1800,
    duty: 300,
    gst: 1200,
    storage: 400,
    other: 0,
    wholesale: 1250,
  },
};
test("costs include each pool and each charge once with unrounded batch totals", () => {
  const result = investment(estimate.parse(input));
  assert.deepEqual(result, {
    purchases: 5400,
    cash: 9100,
    perReady: 910,
    revenue: 12500,
    margin: 27.2,
    missing: [],
  });
  const demo = investment({ ...input, ready: 3, costs: { ...input.costs, other: 1 } });
  assert.equal(demo.cash, 6301);
  assert.equal(demo.perReady, 2100);
  assert.ok(demo.margin < 0);
});
test("missing costs never become zero and no saleable units means no margin", () => {
  const missing = investment({ ...input, costs: { ...input.costs, duty: null } });
  assert.equal(missing.cash, null);
  assert.equal(missing.margin, null);
  assert.deepEqual(missing.missing, ["duty"]);
  const reference = investment({
    ...input,
    ready: 0,
    costs: { ...input.costs, ready: null, wholesale: null },
  });
  assert.equal(reference.cash, 5100);
  assert.equal(reference.margin, null);
  assert.equal(reference.perReady, null);
  assert.equal(estimate.safeParse({ ...input, ready: -1 }).success, false);
  assert.equal(estimate.safeParse({ ...input, samples: 1.2 }).success, false);
  assert.equal(estimate.safeParse({ ...input, costs: { ...input.costs, freight: 1.5 } }).success, false);
  assert.equal(estimate.safeParse({ ...input, master: 0, ready: 0, samples: 0 }).success, false);
});
test("portfolio sums both hubs, flags unknown batches and handles 360 products", () => {
  const rows = Array.from({ length: 360 }, (_, i) => ({
    product_code: "P-" + i,
    name: "Test",
    investment: investment(input),
  }));
  const totals = portfolio([...rows, rows[0], { ...rows[1], investment: { cash: null } }]);
  assert.equal(totals.products.length, 360);
  assert.equal(totals.known, String(361 * 9100));
  assert.equal(totals.missing, 1);
  assert.equal(totals.products[0].known, "18200");
  assert.equal(totals.products[1].missing, 1);
});

import { readFileSync } from "node:fs";
import { indexFixture, manifest } from "./legacy-hold.mjs";
import { legacyBaseline } from "./release-evidence.mjs";

test("legacy quarantine accounts for both sources, with stable keys and zero movement", () => {
  const { entries, summary } = manifest();
  assert.deepEqual(summary, legacyBaseline);
  assert.equal(entries.filter((e) => e.collision).length, 2 * summary.shared);
  assert.equal(new Set(entries.map((r) => r.ref)).size, 534);
  assert.equal(entries.filter((e) => e.disposition !== "hold_for_review").length, 0);
  assert.doesNotMatch(JSON.stringify(entries), /@|https?:|document_url|checked_by|notes/);
});

test("a missing parent, duplicate key, extra statement or non-demo row blocks the dry run", () => {
  const text = readFileSync("supabase/demo-seed.sql", "utf8");
  const parent = text.split("\n").find((l) => l.startsWith("insert into public.hub "));
  assert.ok(parent);
  for (const bad of [
    text.replace(parent, ""),
    text + "\n" + parent,
    text + "\ndelete from public.supplier;",
    text.replace("values (true);", "values (false);"),
  ]) {
    assert.throws(() => indexFixture("demo-seed", bad));
  }
  assert.throws(() => indexFixture("unknown", text));
});
