import { check } from "../field/media.js";
import { costFields, investment } from "../warehouse/costs.js";

const one = async (db, sql, args) => (await db.query(sql, args)).rows[0];

// Each original purchase carries all its costs. Strip transfers and splits
// out of its physical quantity, then count each child at its current location.
export function purchaseSummary(positions) {
  const root = positions.find((p) => !p.purchase_batch);
  const parsed = costFields.safeParse({
    ...Object.fromEntries(Object.keys(costFields.shape).map((k) => [k, null])),
    ...root.costs,
  });
  const estimate = parsed.success ? investment({ ...root, costs: parsed.data }) : null;
  const sum = (k) => positions.reduce((n, p) => n + p[k], 0);
  return {
    code: root.code,
    ready: root.ready,
    available: sum("available"),
    incoming: sum("incoming"),
    free: sum("free"),
    held: sum("held"),
    cash: estimate?.cash ?? null,
    margin: estimate?.margin ?? null,
    perReady: estimate?.perReady ?? null,
    wholesale: parsed.success ? parsed.data.wholesale : null,
    positions: positions.map((p) => ({
      code: p.code,
      hub: p.hub,
      stage: p.stage,
      quantity: p.ready - p.moved,
      available: p.available,
      incoming: p.incoming,
      held: p.held,
      free: p.free,
    })),
  };
}

async function evidence(db, spec) {
  const { rows } = await db.query(
    `with positions as materialized (
       select p.*,coalesce(p.purchase_batch,p.code) as root from warehouse.positions p where p.spec=$1
    ), shipments as (
       select p.root,count(distinct o.buyer) as buyers,
         sum(o.qty-o.restocked_qty-o.quarantined_qty-o.inspection_qty)::int as net_units
       from positions p join warehouse.orders o on o.batch=p.code
       join warehouse.receipts r on r.order_ref=o.ref
       where o.state in ('shipped','return_qc','quarantined','restocked')
         and exists(select 1 from warehouse.events e where e.batch=o.batch and e.command->>'order'=o.ref
             and e.command->>'action'='ship' and e.recorded_at>=r.verified_at)
       group by p.root
    )
    select p.root,p.code,p.hub,p.stage,p.master,p.samples,p.ready,p.moved,p.available,p.incoming,p.held,
      p.free,p.purchase_batch,p.costs,case when s.buyers>=5 then s.net_units end as shipped
    from positions p left join shipments s on s.root=p.root order by p.root,p.code`,
    [spec],
  );
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.root)) groups.set(row.root, []);
    groups.get(row.root).push(row);
  }
  const batches = Array.from(groups.values(), (group) => ({
    ...purchaseSummary(group),
    shipped: group[0].shipped,
  }));
  // Compare what the reviewer could see, using a deterministic order.
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(batches)));
  const stamp = Array.from(new Uint8Array(hash), (x) => x.toString(16).padStart(2, "0")).join("");
  return { batches, stamp };
}

async function current(db, spec) {
  return one(db, "select name,revision,variant,product_code from expansion.catalogue where spec=$1", [spec]);
}
const manager = async (db, user) =>
  !!(await one(db, "select 1 from expansion.managers where staff=$1", [user.staff]));

export async function portfolio(db, user, { spec, page }) {
  check(user.role === "review", 403, "access");
  if (!spec) {
    const { rows } = await db.query(
      `select r.id,r.spec,r.version,r.created_at,r.proposal->>'intent' as intent,
      r.proposal->>'cycle' as cycle,d.outcome,c.name,c.revision
      from expansion.recommendations r left join expansion.assessments d on d.recommendation=r.id
      left join expansion.catalogue c on c.spec=r.spec
      order by (d.id is null) desc,r.created_at desc,r.id limit 13 offset $1`,
      [(page - 1) * 12],
    );
    return { items: rows.slice(0, 12), more: rows.length > 12, page, role: user.role };
  }
  const listing = await current(db, spec);
  const { rows } = await db.query(
    `select r.id,r.version,r.proposal,r.snapshot,r.stamp,r.created_at,r.author<>$2 as independent,
    d.outcome,d.reason,d.recorded_at,
    (r.proposal#>>'{contact,responded}')::date-(r.proposal#>>'{contact,contacted}')::date as days
    from expansion.recommendations r left join expansion.assessments d on d.recommendation=r.id
    where r.spec=$1 order by r.version desc limit 13 offset $3`,
    [spec, user.staff, (page - 1) * 12],
  );
  check(listing || rows.length, 404, "missing");
  const { batches, stamp } = await evidence(db, spec);
  const assigned = await manager(db, user);
  return {
    role: user.role,
    listing,
    spec,
    batches,
    stamp,
    page,
    more: rows.length > 12,
    items: rows.slice(0, 12).map(({ stamp: captured, ...r }) => ({
      ...r,
      canDecide: assigned && r.independent && !r.outcome,
      current: !!listing && captured === stamp,
    })),
  };
}

export async function recordReview(db, user, c) {
  check(user.role === "review", 403, "access");
  await db.query("select pg_advisory_xact_lock(hashtextextended($1,0))", ["review:" + c.spec]);
  if (c.action === "recommend") {
    const prev = await one(
      db,
      `select author=$2 and spec=$3 and version=$4::int+1 and proposal=$5::jsonb
        and stamp=$6 as same from expansion.recommendations where id=$1`,
      [c.id, user.staff, c.spec, c.version, c.proposal, c.stamp],
    );
    if (prev) return check(prev.same, 409, "stale");
    check(await current(db, c.spec), 404, "missing");
    const last = await one(
      db,
      `select r.version,d.id from expansion.recommendations r
      left join expansion.assessments d on d.recommendation=r.id where r.spec=$1 order by r.version desc limit 1`,
      [c.spec],
    );
    check(!last || last.id, 409, "pending");
    check((last?.version ?? 0) === c.version, 409, "stale");
    const contact = c.proposal.contact;
    if (contact)
      check(
        (contact.responded || contact.contacted) <= new Date().toISOString().slice(0, 10),
        400,
        "invalid",
      );
    const { batches, stamp } = await evidence(db, c.spec);
    check(stamp === c.stamp, 409, "stale");
    await db.query(
      `insert into expansion.recommendations(id,spec,author,version,proposal,snapshot,stamp)
      values($1,$2,$3,$4,$5,$6,$7)`,
      [c.id, c.spec, user.staff, c.version + 1, c.proposal, JSON.stringify(batches), stamp],
    );
    return;
  }
  check(await manager(db, user), 403, "access");
  const row = await one(
    db,
    `select r.author,r.stamp,d.id is not null as decided,
    d.id=$3 and d.manager=$4 and d.reason=$5 and d.outcome=$6 as same
    from expansion.recommendations r left join expansion.assessments d on d.recommendation=r.id
    where r.spec=$1 and r.id=$2`,
    [c.spec, c.recommendation, c.id, user.staff, c.reason, c.outcome],
  );
  check(row, 404, "missing");
  check(row.author !== user.staff, 403, "access");
  if (row.decided) return check(row.same, 409, "stale");
  if (c.outcome === "approve") {
    check(await current(db, c.spec), 404, "missing");
    check((await evidence(db, c.spec)).stamp === row.stamp, 409, "stale");
  }
  await db.query(
    `insert into expansion.assessments(id,recommendation,author,manager,outcome,reason)
    values($1,$2,$3,$4,$5,$6)`,
    [c.id, c.recommendation, row.author, user.staff, c.outcome, c.reason],
  );
}
