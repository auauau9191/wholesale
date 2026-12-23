// The rehearsal never executes the source SQL or imports a live record.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import pg from "pg";
import { records, reconcile } from "./warehouse-legacy.mjs";

const keys = {
  app_settings: [],
  supplier: ["supplier_code"],
  product: ["product_id"],
  sample_unit: ["unit_id"],
  spec_revision: ["product_id", "revision"],
  category: ["code"],
  container: ["container_no"],
  hub: ["hub_code"],
};
const links = {
  product: [
    ["supplier_code", "supplier"],
    ["category_code", "category"],
    ["master_hub", "hub"],
  ],
  sample_unit: [
    ["product_id", "product"],
    ["hub_code", "hub"],
    ["container_no", "container", true],
  ],
  spec_revision: [["product_id", "product"]],
  container: [["destination_hub", "hub"]],
};
const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const key = (name, table, parts) => [name, table, ...parts.map((s) => encodeURIComponent(s))].join("/");

export function indexFixture(name, source) {
  assert.ok(["demo-seed", "import"].includes(name));
  const data = records(source);
  const entries = new Map();
  for (const [table, rows] of Object.entries(data)) {
    for (const row of rows) {
      const parts = keys[table].map((k) => row[k]);
      assert.ok(
        parts.every((v) => v?.trim() && v === v.trim()),
        "Missing business identifier",
      );
      const ref = key(name, table, parts);
      assert.ok(!entries.has(ref), "Duplicate business identifier in one source");
      const references = (links[table] ?? []).flatMap(([field, type, optional]) => {
        if (!row[field] && optional) return [];
        assert.ok(row[field], "Missing required relationship");
        return [key(name, type, [row[field]])];
      });
      entries.set(ref, { ref, fingerprint: digest(row), references, disposition: "hold_for_review" });
    }
  }
  for (const entry of entries.values()) {
    for (const ref of entry.references) assert.ok(entries.has(ref), "Missing related record in this source");
  }
  return [...entries.values()].sort((a, b) => (a.ref < b.ref ? -1 : 1));
}

export function manifest() {
  const entries = ["import", "demo-seed"].flatMap((name) =>
    indexFixture(name, readFileSync(new URL("../../supabase/" + name + ".sql", import.meta.url), "utf8")),
  );
  const { summary, rows } = reconcile();
  const units = new Map(entries.filter((e) => e.ref.includes("/sample_unit/")).map((e) => [e.ref, e]));
  for (const row of rows)
    for (const unit of [row.imported, row.demo].filter(Boolean)) {
      const name = unit === row.imported ? "import" : "demo-seed";
      const target = units.get(key(name, "sample_unit", [row.unit_id]));
      assert.ok(target && !target.evidence, "Missing or repeated unit in manifest");
      target.evidence = unit.evidence;
      target.collision = !!(row.imported && row.demo);
      target.differences = row.differences;
    }
  assert.ok([...units.values()].every((row) => row.evidence));
  return {
    entries,
    summary: {
      fingerprint: digest(entries),
      records: entries.length,
      units: units.size,
      shared: summary.shared,
      unresolved: [...units.values()].filter((u) => u.evidence === "no_signed_revision").length,
      incomplete: [...units.values()].filter((u) => u.evidence === "missing_date_or_document").length,
      released: entries.filter((e) => e.disposition !== "hold_for_review").length,
    },
  };
}

export async function rehearseHold(url) {
  assert.match(url ?? "", /^postgresql:\/\/postgres@127\.0\.0\.1:\d+\/postgres$/);
  const { entries, summary } = manifest();
  const db = new pg.Client(url);
  try {
    await db.connect();
    await db.query("begin");
    await db.query(`create temporary table legacy_hold(
   ref text primary key, fingerprint text not null, details jsonb not null,
   check (details->>'disposition' is not distinct from 'hold_for_review')
  ) on commit drop`);
    const stage = async (batch) => {
      const rows = JSON.stringify(batch);
      const result = await db.query(
        `insert into pg_temp.legacy_hold
     select e->>'ref',e->>'fingerprint',e from jsonb_array_elements($1) as t(e)
     on conflict(ref) do nothing`,
        [rows],
      );
      const drift = await db.query(
        `select 1 from jsonb_array_elements($1) as t(e)
      left join pg_temp.legacy_hold h on h.ref=e->>'ref' where h.details is distinct from e`,
        [rows],
      );
      assert.equal(drift.rowCount, 0, "Existing identity has different content");
      return result.rowCount;
    };
    assert.equal(await stage(entries), entries.length);
    assert.equal(await stage(entries), 0);
    await assert.rejects(stage([{ ...entries[0], fingerprint: "changed" }]), /different content/);
    await db.query("savepoint bad_release");
    await assert.rejects(db.query("update pg_temp.legacy_hold set details='{}'"), { code: "23514" });
    await db.query("rollback to bad_release");
    const stored = (await db.query("select details from pg_temp.legacy_hold")).rows.map((r) => r.details);
    assert.deepEqual(new Map(stored.map((e) => [e.ref, e])), new Map(entries.map((e) => [e.ref, e])));
    await db.query("rollback");
    assert.equal(
      (await db.query("select to_regclass('pg_temp.legacy_hold') as leftover")).rows[0].leftover,
      null,
    );
    return summary;
  } finally {
    await db.end();
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const result = manifest();
  console.log(JSON.stringify(process.argv.includes("--details") ? result : result.summary, null, 2));
}
