import { toItems } from "./paging.js";

// Keep the query on every page. The backend adds id as a stable tie-breaker.
export async function catalogueRows(entity, query, sort, limit = Infinity) {
  const rows = [];
  const cursors = new Set();
  let cursor;
  while (rows.length < limit) {
    const count = Math.min(100, limit - rows.length);
    const page = await entity.filter(query, { sort, limit: count, ...(cursor ? { cursor } : {}) });
    const items = toItems(page);
    rows.push(...items.slice(0, count));
    if (!page?.has_more || rows.length === limit) break;
    cursor = page.next_cursor;
    if (!cursor || !items.length || cursors.has(cursor)) throw new Error("Catalogue page unavailable");
    cursors.add(cursor);
  }
  return rows;
}

export function supplierRows(entity, { categoryCode, limit } = {}) {
  const query = { pipeline_stage: "live" };
  // The entity layer treats scalar equality on an array as membership.
  if (categoryCode) query.category_codes = categoryCode;
  return catalogueRows(entity, query, "-verification_score", limit);
}
