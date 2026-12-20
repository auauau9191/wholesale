import { z } from "zod";
import { check } from "../field/media.js";

const money = z
  .string()
  .trim()
  .regex(/^(?:0|[1-9]\d{0,5})(?:\.\d{1,2})?$/);
const units = z.int().min(1).max(1000000);
const text = z.string().trim().min(2).max(240);
const scenario = z
  .strictObject({
    quantity: units,
    sold: units.or(z.literal(0)),
    landed: money,
    price: money,
    selling: money,
    setup: money,
  })
  .refine((x) => x.sold <= x.quantity);
const brief = z
  .strictObject({
    kind: z.enum(["label", "packaging", "variant", "oem", "odm"]),
    requirements: text,
    minimum: units.nullable(),
    rights: text.nullable(),
    confidentiality: text.nullable(),
    from: z.iso.date().nullable(),
    until: z.iso.date().nullable(),
    design: text.nullable(),
  })
  .refine((x) => (!x.from && !x.until) || (x.from && x.until && x.from <= x.until));
export const planDocument = z
  .strictObject({
    scenarios: z.array(scenario).max(2),
    brief: brief.nullable(),
  })
  .refine((x) => x.scenarios.length || x.brief);
export const recommendation = z
  .strictObject({
    cycle: z.enum(["weekly", "monthly", "seasonal"]),
    intent: z.enum(["restock", "rotate", "retain"]),
    quantity: units.nullable(),
    reason: text,
    contact: z
      .strictObject({
        reference: text,
        contacted: z.iso.date(),
        responded: z.iso.date().nullable(),
        offer: text.nullable(),
        terms: text.nullable(),
      })
      .refine((x) => !x.responded || x.responded >= x.contacted)
      .nullable(),
  })
  .refine((x) => (x.intent === "restock") === (x.quantity !== null));

function cents(value) {
  const [whole, fraction = ""] = value.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

// All amounts are AUD cents. Charge the full planned purchase up front and
// leave unsold units unvalued. Never infer terms from market observations.
export function cashScenario(x) {
  const opening = x.quantity * cents(x.landed) + cents(x.setup);
  const revenue = x.sold * cents(x.price);
  const selling = x.sold * cents(x.selling);
  const contribution = cents(x.price) - cents(x.selling);
  const net = revenue - selling - opening;
  const breakEven = opening === 0 ? 0 : contribution <= 0 ? null : Math.ceil(opening / contribution);
  return {
    opening,
    revenue,
    selling,
    net,
    unsold: x.quantity - x.sold,
    breakEven: breakEven !== null && breakEven <= x.quantity ? breakEven : null,
  };
}

export async function savePlan(db, user, c) {
  check(user.role === "buyer", 403, "access");
  const args = [user.staff, c.spec, c.version, JSON.stringify(c.document)];
  // Transaction lock also covers simultaneous first creates. JSONB equality
  // permits a retry only if the same version and entire document match.
  await db.query("select pg_advisory_xact_lock(hashtextextended($1,0))", [
    "plan:" + user.staff + ":" + c.spec,
  ]);
  const {
    rows: [prior],
  } = await db.query(
    `select version,document is not null as active,
      (version=$3::int+1 and coalesce(document,'null'::jsonb)=$4::jsonb) as retry
      from expansion.plans where owner=$1 and spec=$2`,
    args,
  );
  if (prior?.retry) return;
  check((prior?.version ?? 0) === c.version, 409, "stale");
  if (c.document)
    check(
      (await db.query("select 1 from expansion.catalogue where spec=$1", [c.spec])).rowCount,
      404,
      "missing",
    );
  else check(prior?.active, 404, "missing");
  await db.query(
    `insert into expansion.plans(owner,spec,version,document) values($1,$2,$3::int+1,nullif($4::jsonb,'null'::jsonb))
    on conflict(owner,spec) do update set document=excluded.document,version=excluded.version,updated_at=clock_timestamp()`,
    args,
  );
}

export async function plans(db, user, { spec, page }) {
  check(user.role === "buyer", 403, "access");
  const { rows } = await db.query(
    `select l.spec,c.name,c.revision,c.variant,c.product_code,
    c.spec is not null as active,p.version,p.updated_at,p.document
    from expansion.listings l left join expansion.catalogue c on c.spec=l.spec
    left join expansion.plans p on p.spec=l.spec and p.owner=$1
    where ($2::text is null and p.document is not null)
       or (l.spec=$2 and (c.spec is not null or p.document is not null))
    order by p.updated_at desc,l.spec limit 13 offset $3`,
    [user.staff, spec, spec ? 0 : (page - 1) * 12],
  );
  if (spec) check(rows.length, 404, "missing");
  const items = rows.slice(0, 12).map(({ document, version, ...row }) => ({
    ...row,
    version: version ?? 0,
    kind: document?.brief?.kind,
    scenarios: (document?.scenarios ?? []).map(cashScenario),
    document: spec ? document : undefined,
  }));
  return { role: user.role, page, items, more: rows.length > 12 };
}
