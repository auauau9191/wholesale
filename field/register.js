import { check } from "./media.js";

// Matching is a review aid for this China-only register. No fuzzy name matches,
// no cross-jurisdiction assumptions, and no writes from draft/submit requests.
const fold = (s) => (s || "").normalize("NFKC").trim().replace(/\s+/gu, " ").toUpperCase();
const legal = (s) => fold(s).replace(/\s/gu, "");
const registration = (s) => fold(s).replace(/[\s-]/gu, "");
export function identity(company) {
  const name = legal(company.legal);
  const number = registration(company.registration);
  if (!/^[A-Z0-9]{1,100}$/.test(number) || !name || name.length > 240) return null;
  return { name, number };
}

function match(body, byNumber, byName) {
  const key = identity(body.company);
  if (!key || !body.files.some((f) => f.kind === "registration" && !f.product)) return "incomplete";
  const found = byNumber.get(key.number);
  if (found) return found.legal_key === key.name ? "S-" + found.supplier_number : "conflict";
  return byName.has(key.name) ? "conflict" : "new";
}

export async function reviewHints(db, visits) {
  const queue = visits.filter((v) => v.status === "submitted");
  if (!queue.length) return;
  // Only the reviewer, already allowed to see accepted records, gets match hints.
  const { rows } = await db.query("select supplier_number,registration_key,legal_key from field.suppliers");
  const byNumber = new Map(rows.map((r) => [r.registration_key, r]));
  const byName = new Set(rows.map((r) => r.legal_key));
  for (const v of queue) v.match = match(v.body, byNumber, byName);
}

export async function register(db, v, decision) {
  const key = identity(v.body.company);
  check(key && v.body.files.some((f) => f.kind === "registration" && !f.product), 400, "identity");
  let number;
  if (decision === "new") {
    // Both keys are unique. A concurrent acceptance requires a fresh review,
    // never silently joining a company the reviewer hasn't seen.
    const { rows } = await db.query(
      "insert into field.suppliers(registration_key,legal_key) values($1,$2) on conflict do nothing returning supplier_number",
      [key.number, key.name],
    );
    number = rows[0]?.supplier_number;
  } else {
    const { rows } = await db.query(
      "select supplier_number from field.suppliers where registration_key=$1 and legal_key=$2",
      [key.number, key.name],
    );
    number = rows[0]?.supplier_number;
    check(number && decision === "S-" + number, 409, "identity");
  }
  check(number, 409, "identity");
  await db.query(
    "insert into field.supplier_visits(visit,supplier_number,accepted_version) values($1,$2,$3)",
    [v.id, number, v.version + 1],
  );
}

// The scope is exactly the caller's authorised visits. Exclude unlinked legacy
// acceptances and keep supplier-product identity independent of revisions/tags.
export function progress(visits) {
  const suppliers = new Map(),
    groups = new Map();
  let accepted = 0,
    unlinked = 0,
    missing = 0,
    ambiguous = 0,
    repeated = 0;
  for (const v of visits) {
    if (v.status !== "accepted") continue;
    accepted++;
    if (!v.supplier) {
      unlinked++;
      continue;
    }
    if (!suppliers.has(v.supplier)) suppliers.set(v.supplier, new Map());
    const models = suppliers.get(v.supplier);
    for (const p of v.body.products) {
      const code = fold(p.model);
      const category = fold(p.category);
      if (!code || !category) {
        missing++;
        continue;
      }
      if (!models.has(code)) models.set(code, new Map());
      const categories = models.get(code);
      if (categories.has(category)) repeated++;
      else categories.set(category, p.category.trim());
    }
  }
  let products = 0,
    selected = 0;
  for (const [supplier, models] of suppliers) {
    let count = 0;
    for (const categories of models.values()) {
      if (categories.size !== 1) {
        ambiguous++;
        continue;
      }
      const [[key, name]] = categories;
      if (!groups.has(key)) groups.set(key, { name, counts: new Map() });
      const group = groups.get(key);
      group.counts.set(supplier, (group.counts.get(supplier) || 0) + 1);
      count++;
    }
    if (count >= 3) selected++;
    products += count;
  }
  const categories = Array.from(groups.values(), ({ name, counts }) => {
    const sizes = [...counts.values()];
    const qualified = sizes.filter((n) => n >= 3).length;
    return {
      name,
      suppliers: counts.size,
      products: sizes.reduce((a, b) => a + b, 0),
      qualified,
      covered: qualified >= 3,
    };
  }).sort((a, b) => Number(a.covered) - Number(b.covered) || a.name.localeCompare(b.name));
  return {
    targets: { categories: 40, suppliers: 120, products: 360 },
    visits: visits.length,
    accepted,
    unlinked,
    missing,
    ambiguous,
    repeated,
    selected,
    suppliers: suppliers.size,
    products,
    categories,
    covered: categories.filter((c) => c.covered).length,
  };
}
