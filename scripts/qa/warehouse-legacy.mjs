// Read just the two repository fixtures. No SQL execution, database or API.
// This deliberately accepts only their generated one-row INSERT syntax.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

export function records(source) {
  const rows = {
    sample_unit: [],
    spec_revision: [],
    product: [],
    hub: [],
    category: [],
    supplier: [],
    app_settings: [],
    container: [],
  };
  for (const line of source.split(/\r?\n/)) {
    if (!line.trim() || line.startsWith("--") || ["begin;", "commit;"].includes(line)) continue;
    const match =
      /^insert into public\.([a-z_]+) \(([^)]+)\) values \((.+)\)(?: on conflict \(id\) do nothing)?;$/.exec(
        line,
      );
    assert.ok(match && Object.hasOwn(rows, match[1]), "Unexpected snapshot format");
    const columns = match[2].replaceAll('"', "").split(", ");
    assert.ok(
      new Set(columns).size === columns.length && columns.every((k) => /^[a-z_][a-z_0-9]*$/.test(k)),
      "Unexpected snapshot columns",
    );
    const tokens = match[3].match(/'(?:''|[^'])*'(?:::jsonb)?|true|false|null|-?\d+(?:\.\d+)?/g);
    assert.ok(
      tokens && tokens.join(", ") === match[3] && columns.length === tokens.length,
      "Unexpected snapshot value",
    );
    const row = Object.fromEntries(
      columns.map((k, i) => {
        const v = tokens[i].replace(/::jsonb$/, "");
        return [k, v === "null" ? null : v.startsWith("'") ? v.slice(1, -1).replaceAll("''", "'") : v];
      }),
    );
    assert.equal(tokens[columns.indexOf("is_demo")], "true", "Expected demo rows");
    if (["sample_unit", "spec_revision"].includes(match[1]))
      assert.ok(row.product_id && row.revision, "Expected product and revision");
    // Match column defaults from supabase/schema.sql only for omitted values.
    if (match[1] === "sample_unit") {
      if (!("is_master" in row)) row.is_master = "false";
      if (!("status" in row)) row.status = "in_transit";
    }
    rows[match[1]].push(row);
  }
  assert.ok(rows.sample_unit.length && rows.spec_revision.length, "Missing fixture data");
  return rows;
}

const fields = [
  "product_id",
  "revision",
  "colour",
  "hub_code",
  "is_master",
  "status",
  "qc_result",
  "shelf_location",
  "container_no",
];
function inspect(source, name) {
  const { sample_unit, spec_revision } = records(source);
  const result = new Map();
  for (const unit of sample_unit) {
    assert.ok(unit.unit_id && !result.has(unit.unit_id), "Missing or repeated unit ID in one fixture");
    const signed = spec_revision.filter(
      (s) => s.status === "signed" && s.product_id === unit.product_id && s.revision === unit.revision,
    );
    const evidence = !signed.length
      ? "no_signed_revision"
      : signed.length > 1
        ? "ambiguous_revision"
        : !signed[0].signed_date || !signed[0].document_url?.trim()
          ? "missing_date_or_document"
          : "unverified_reference";
    // Keep an explicit allowlist. Do not export staff names, notes or URLs.
    result.set(unit.unit_id, {
      key: name + "/" + unit.unit_id,
      evidence,
      ...Object.fromEntries(fields.map((k) => [k, unit[k] ?? null])),
    });
  }
  return result;
}
export function reconcile() {
  const load = (name) =>
    inspect(readFileSync(new URL("../../supabase/" + name + ".sql", import.meta.url), "utf8"), name);
  const imported = load("import"),
    demo = load("demo-seed");
  const ids = [...new Set([...imported.keys(), ...demo.keys()])].sort();
  const rows = ids.map((id) => {
    const left = imported.get(id),
      right = demo.get(id);
    return {
      unit_id: id,
      imported: left,
      demo: right,
      differences: left && right ? fields.filter((f) => left[f] !== right[f]) : [],
      disposition: "hold_for_review",
    };
  });
  const shared = rows.filter((r) => r.imported && r.demo);
  const evidence = (units) => {
    const tally = {};
    for (const row of units.values()) tally[row.evidence] = (tally[row.evidence] ?? 0) + 1;
    return tally;
  };
  return {
    summary: {
      imported: imported.size,
      demo: demo.size,
      distinctIds: ids.length,
      shared: shared.length,
      differences: Object.fromEntries(
        fields.map((f) => [f, shared.filter((r) => r.differences.includes(f)).length]),
      ),
      evidence: { imported: evidence(imported), demo: evidence(demo) },
    },
    rows,
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const report = reconcile();
  console.log(JSON.stringify(process.argv.includes("--details") ? report : report.summary, null, 2));
}
