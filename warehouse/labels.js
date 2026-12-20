import { z } from "zod";
import { check } from "../field/media.js";
import { normaliseBarcode } from "./barcodes.js";

export const barcode = z.string().max(24).transform(normaliseBarcode).pipe(z.string());
const query = z.union([
  z.strictObject({ barcode }),
  z.strictObject({ batch: z.string().regex(/^[A-Z0-9-]{2,32}$/) }),
]);

// The same scoped projection drives lookup and label printing. Never expose
// right references, buyer details, cost data or document locations in a scan.
export async function labelLookup(db, scope, body) {
  const input = query.parse(body);
  const { rows } = await db.query(
    `
    select l.barcode,l.batch,l.tag,b.spec,b.hub,b.stage,b.eligible,b.available,
      coalesce(u.kind,'batch') as kind,
      case when u.kind='master' then 'sealed'
           when u.dispatched_at is not null then 'sent'
           when u.right_ref is not null then 'claimed'
           when u.kind='sample' then 'free' else b.stage end as state,
      s.variant,s.revision,'P-'||p.product_number as product_code, item->>'name' as name
    from warehouse.labels l join warehouse.positions b on b.code=l.batch
    left join warehouse.units u on u.tag=l.tag and u.batch=l.batch
    join warehouse.specs s on s.ref=b.spec
    join field.units p on p.product=s.product
    join field.supplier_visits v on v.visit=p.visit
    join field.events e on e.visit=v.visit and e.version=v.accepted_version
    cross join lateral jsonb_array_elements(e.snapshot->'products') item
    where item->>'id'=p.product::text and l.retired_at is null and ($1='ALL' or b.hub=$1)
    and (l.barcode=$2 or l.batch=$3)
    order by l.tag nulls first`,
    [scope, input.barcode ?? null, input.batch ?? null],
  );
  // Unknown, retired and out-of-scope numbers have the same response.
  check(rows.length && (!input.barcode || rows.length === 1), 404, "barcode");
  return { labels: rows };
}

// The caller already holds the batch lock and has verified hub access.
// Lock a sample against concurrent dispatch before replacing its label.
export async function replaceLabel(db, batch, c) {
  const {
    rows: [old],
  } = await db.query(
    "select tag from warehouse.labels where barcode=$1 and batch=$2 and retired_at is null for update",
    [c.barcode, batch.code],
  );
  check(old, 409, "barcode");
  if (old.tag) {
    const unit = await db.query(
      "select tag from warehouse.units where tag=$1 and dispatched_at is null and replaced_by is null for update",
      [old.tag],
    );
    check(unit.rowCount, 409, "sample");
  }
  await db.query("update warehouse.labels set retired_at=clock_timestamp() where barcode=$1", [c.barcode]);
  const {
    rows: [next],
  } = await db.query("insert into warehouse.labels(batch,tag) values ($1,$2) returning barcode", [
    batch.code,
    old.tag,
  ]);
  return { batch: batch.code, tag: old.tag, previous: c.barcode, barcode: next.barcode };
}
