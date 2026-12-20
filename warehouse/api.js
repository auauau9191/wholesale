import { z } from "zod";
import { barcode, labelLookup, replaceLabel } from "./labels.js";
import { check, parse, reply } from "../field/media.js";
import { investment, portfolio, estimate, quantities, costFields } from "./costs.js";

const code = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9-]{2,32}$/);
const spec = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9-]{1,48}$/);
const label = z.string().trim().min(1).max(140);
const hub = z.enum(["BNE", "SYD"]);
const receive = z
  .strictObject({
    action: z.literal("plan"),
    batch: code,
    spec,
    hub,
    shipment: label,
    origin: label,
    ...quantities,
    costs: costFields,
  })
  .refine((x) => x.ready + x.samples + x.master > 0);
const order = z.strictObject({
  action: z.enum(["cancel", "confirm", "ship"]),
  order: code,
});
const command = z.strictObject({
  requestId: z.uuid(),
  data: z.union([
    receive,
    order,
    z.strictObject({
      action: z.enum(["return", "restock", "quarantine"]),
      order: code,
      qty: z.int().min(1).max(1000000),
      version: z.int().min(0),
      note: label,
    }),
    z.strictObject({
      action: z.enum(["partial", "transfer", "damage"]),
      batch: code,
      spec,
      child: code,
      qty: z.int().min(1).max(1000000),
      hub,
      note: label,
    }),
    z.strictObject({ action: z.literal("replaceMaster"), batch: code, barcode, note: label }),
    z.strictObject({ action: z.literal("relabel"), batch: code, barcode, note: label }),
    z.strictObject({ action: z.literal("cost"), batch: code, costs: costFields }),
    z.strictObject({ action: z.literal("arrive"), batch: code, expected: z.int().min(0).max(1000000) }),
    z.strictObject({ action: z.enum(["pass", "block"]), batch: code, note: label }),
    z.strictObject({
      action: z.literal("hold"),
      batch: code,
      spec,
      order: code,
      buyer: code,
      qty: z.int().min(1).max(1000000),
    }),
    z.strictObject({ action: z.literal("claim"), right: code, spec, buyer: code }),
    z.strictObject({ action: z.literal("sendSample"), tag: z.string().trim().toUpperCase().max(48) }),
  ]),
});
const one = async (db, sql, values = []) => (await db.query(sql, values)).rows[0];
const inScope = (scope, hub) => scope === "ALL" || scope === hub;
const lock = (db, key) => db.query("select pg_advisory_xact_lock(hashtextextended($1,0))", [key]);

async function board(db, scope, staff) {
  const specs = (
    await db.query(
      "select ref,product_code,supplier_code,name,variant,revision from warehouse.approved_specs order by name,variant,revision",
    )
  ).rows;
  const batches = (
    await db.query(
      `
   select p.*,s.variant,s.revision, 'P-'||u.product_number as product_code,
     'S-'||l.supplier_number as supplier_code, item->>'name' as name
   from warehouse.positions p join warehouse.specs s on s.ref=p.spec
   join field.units u on u.product=s.product join field.supplier_visits l on l.visit=u.visit
   join field.events e on e.visit=l.visit and e.version=l.accepted_version
   cross join lateral jsonb_array_elements(e.snapshot->'products') item
   where item->>'id'=s.product::text and ($1='ALL' or p.hub=$1)
   order by p.created_at desc,p.code`,
      [scope],
    )
  ).rows;
  const codes = batches.map((b) => b.code);
  const units = (
    await db.query(
      "select tag,batch,kind,right_ref,dispatched_at,replaced_by from warehouse.units where batch=any($1) order by tag",
      [codes],
    )
  ).rows;
  const orders = (
    await db.query(
      `select o.ref,o.buyer,o.batch,o.qty,o.amount::text,o.expires_at,o.inspection_qty,o.restocked_qty,o.quarantined_qty,o.inspection_version,
   case when o.state='shipped' then o.qty-o.restocked_qty-o.quarantined_qty else o.inspection_qty end as inspection_limit,
   case when o.state='held' and o.expires_at<=statement_timestamp() then 'expired' else o.state end as state,
   r.event_ref is not null and r.verified_at<=statement_timestamp() as paid
   from warehouse.orders o left join warehouse.receipts r on r.order_ref=o.ref
   where o.batch=any($1) order by o.expires_at desc`,
      [codes],
    )
  ).rows;
  const history = (
    await db.query(
      `select e.batch,e.command->>'action' as action,e.command->>'note' as note,
   e.recorded_at, s.code as actor,e.result from warehouse.events e join field.staff s on s.id=e.actor
   where e.batch=any($1)
   union all
   select b.code,e.command->>'action',e.command->>'note',e.recorded_at,s.code,e.result
   from warehouse.events e join field.staff s on e.actor=s.id
   join warehouse.batches b on b.code=coalesce(e.result->>'child',e.result->>'previousBatch')
   where b.code=any($1) and e.command->>'action' in ('transfer','damage','partial','replaceMaster')
   order by recorded_at desc`,
      [codes],
    )
  ).rows;
  // Include approved catalogue variants with zero local stock. Scope has
  // already been applied to batches, including those still in transit.
  const inventory = new Map(specs.map((s) => [s.ref, { ...s, available: 0, free: 0, incomingReady: 0 }]));
  const index = new Map();
  for (const b of batches) {
    const position = inventory.get(b.spec);
    if (position) {
      position.available += b.available;
      position.free += b.free;
      if (b.stage === "transit") position.incomingReady += b.incoming;
    }
    b.investment = b.purchase_batch ? null : investment(b);
    b.transfer_hub = b.hub === "BNE" ? "SYD" : "BNE";
    b.units = [];
    b.orders = [];
    b.history = [];
    index.set(b.code, b);
  }
  for (const [group, rows] of Object.entries({ units, orders, history }))
    for (const row of rows) index.get(row.batch)[group].push(row);
  for (const b of batches) {
    b.can_replace_master =
      staff.role === "reviewer" &&
      b.eligible &&
      b.stage === "qc" &&
      b.master === 1 &&
      b.ready === 0 &&
      b.samples === 0 &&
      b.history.every((h) => h.actor !== staff.code || !["plan", "arrive"].includes(h.action));
  }
  return {
    scope,
    specs: [...inventory.values()],
    batches,
    portfolio: portfolio(batches.filter((b) => !b.purchase_batch)),
  };
}

async function findBatch(db, scope, code) {
  const b = await one(
    db,
    "select * from warehouse.batches where code=$1 and ($2='ALL' or hub=$2) for update",
    [code, scope],
  );
  check(b, 404, "batch");
  return b;
}
async function checkSpec(db, ref) {
  check(await one(db, "select 1 from warehouse.approved_specs where ref=$1", [ref]), 409, "spec");
}

// Serialize receipts, damage and transfers on the very same row as holds.
// The source actor can send to the other hub, but cannot receive on its behalf.
async function splitBatch(db, b, c) {
  const p = await one(db, "select available,partial_limit from warehouse.positions where code=$1", [b.code]);
  const transfer = c.action === "transfer";
  check(c.spec === b.spec, 409, "spec");
  check(transfer ? c.hub !== b.hub : c.hub === b.hub, 409, "warehouse");
  check(c.qty <= (c.action === "partial" ? p.partial_limit : p.available), 409, "stock");
  const stage = transfer ? "transit" : "qc";
  await db.query(
    `insert into warehouse.batches
    (code,hub,spec,shipment,origin,master,samples,ready,costs,stage,arrived_at,source_batch,purchase_batch,movement,movement_note)
    values($1,$2,$3,$4,$5,0,0,$6,'{}',$7,case when $7='qc' then clock_timestamp() end,$8,$9,$10,$11)`,
    [
      c.child,
      c.hub,
      b.spec,
      b.shipment,
      transfer ? b.hub : b.origin,
      c.qty,
      stage,
      b.code,
      b.purchase_batch || b.code,
      c.action,
      c.note,
    ],
  );
  return { batch: b.code, child: c.child, qty: c.qty, hub: c.hub, stage };
}

// Require a second person, a master-only receipt and an exact current barcode.
// An ordinary QC pass is never enough to supersede an existing master.
async function replaceMaster(db, staff, b, c) {
  check(staff.role === "reviewer", 403, "reviewer");
  check(b.stage === "qc" && b.master === 1 && !b.ready && !b.samples, 409, "master");
  const prepared = await one(
    db,
    `select 1 from warehouse.events where actor=$1 and batch=$2
    and command->>'action' in ('plan','arrive')`,
    [staff.id, b.code],
  );
  check(!prepared, 403, "reviewer");
  await checkSpec(db, b.spec);
  await lock(db, "master:" + b.spec);
  const old = await one(
    db,
    `select l.tag,l.batch from warehouse.labels l join warehouse.units u on l.tag=u.tag
    join warehouse.batches src on src.code=l.batch where l.barcode=$1 and l.retired_at is null
    and src.hub=$2 and u.spec=$3 and u.kind='master' and u.replaced_by is null for update of l`,
    [c.barcode, b.hub, b.spec],
  );
  check(old, 409, "barcode");
  const tag = b.code + "-M";
  await db.query("update warehouse.labels set retired_at=clock_timestamp() where barcode=$1", [c.barcode]);
  await db.query("update warehouse.units set replaced_by=$1 where tag=$2", [tag, old.tag]);
  await db.query("insert into warehouse.units(tag,batch,spec,kind) values($1,$2,$3,'master')", [
    tag,
    b.code,
    b.spec,
  ]);
  await db.query("update warehouse.batches set stage='passed' where code=$1", [b.code]);
  const current = await one(db, "select barcode from warehouse.labels where tag=$1 and retired_at is null", [
    tag,
  ]);
  return {
    batch: b.code,
    tag,
    previousBatch: old.batch,
    previousTag: old.tag,
    previous: c.barcode,
    barcode: current.barcode,
    stage: "passed",
  };
}
async function batchAction(db, scope, c, staff) {
  if (c.action === "plan") {
    check(inScope(scope, c.hub), 403, "warehouse");
    await checkSpec(db, c.spec);
    await db.query(
      `insert into warehouse.batches(code,hub,spec,shipment,origin,master,samples,ready,costs)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [c.batch, c.hub, c.spec, c.shipment, c.origin, c.master, c.samples, c.ready, c.costs],
    );
    return { batch: c.batch, stage: "transit" };
  }
  const b = await findBatch(db, scope, c.batch);
  if (["partial", "transfer", "damage"].includes(c.action)) return splitBatch(db, b, c);
  if (c.action === "replaceMaster") return replaceMaster(db, staff, b, c);
  if (c.action === "relabel") return replaceLabel(db, b, c);
  if (c.action === "cost") {
    check(!b.purchase_batch, 409, "cost");
    // Never re-price an existing hold. Complete missing fields only.
    check(
      Object.keys(b.costs).every((k) => b.costs[k] === null || c.costs[k] === b.costs[k]),
      409,
      "cost",
    );
    await db.query("update warehouse.batches set costs=$1 where code=$2", [c.costs, c.batch]);
    return { batch: b.code, investment: investment({ ...b, costs: c.costs }) };
  }
  if (c.action === "arrive") {
    check(b.stage === "transit", 409, "stage");
    const remaining = await one(db, "select incoming from warehouse.positions where code=$1", [b.code]);
    check(remaining.incoming === c.expected, 409, "stage");
    await db.query("update warehouse.batches set stage='qc',arrived_at=clock_timestamp() where code=$1", [
      b.code,
    ]);
    return { batch: b.code, stage: "qc" };
  }
  if (c.action === "hold") {
    check(c.spec === b.spec, 409, "spec");
    // The batch lock was acquired in the previous statement. Read a fresh
    // snapshot after contenders commit, including any newly expired holds.
    const p = await one(db, "select available,costs from warehouse.positions where code=$1", [b.code]);
    check(p.available >= c.qty, 409, "stock");
    check(p.costs.wholesale > 0, 409, "cost");
    const r = await one(
      db,
      `insert into warehouse.orders(ref,batch,buyer,qty,amount,expires_at)
       values($1,$2,$3,$4,$5,clock_timestamp()+interval '15 minutes') returning expires_at`,
      [c.order, b.code, c.buyer, c.qty, c.qty * p.costs.wholesale],
    );
    return { batch: b.code, order: c.order, state: "held", qty: c.qty, expires: r.expires_at };
  }
  check(b.stage === "qc", 409, "stage");
  if (c.action === "pass") {
    await checkSpec(db, b.spec);
    await lock(db, "master:" + b.spec);
    const master = await one(
      db,
      "select tag from warehouse.units where spec=$1 and kind='master' and replaced_by is null",
      [b.spec],
    );
    check(b.master ? !master : !!master, 409, "master");
    if (b.master)
      await db.query("insert into warehouse.units(tag,batch,spec,kind) values($1,$2,$3,'master')", [
        b.code + "-M",
        b.code,
        b.spec,
      ]);
    await db.query(
      `insert into warehouse.units(tag,batch,spec,kind)
     select $1||'-S'||lpad(i::text,3,'0'),$1,$2,'sample' from generate_series(1,$3::int) i`,
      [b.code, b.spec, b.samples],
    );
  }
  const stage = c.action === "pass" ? "passed" : "blocked";
  await db.query("update warehouse.batches set stage=$1 where code=$2", [stage, b.code]);
  return { batch: b.code, stage };
}

async function orderAction(db, scope, c) {
  const row = await one(db, "select batch from warehouse.orders where ref=$1", [c.order]);
  check(row, 404, "order");
  const b = await findBatch(db, scope, row.batch);
  const o = await one(
    db,
    `select o.*,o.expires_at<=statement_timestamp() as expired,r.event_ref as payment
    from warehouse.orders o left join warehouse.receipts r on r.order_ref=o.ref and r.verified_at<=statement_timestamp()
    where o.ref=$1 for update of o`,
    [c.order],
  );
  let state;
  if (c.action === "confirm") {
    check(o.payment, 409, "payment");
    check(["held", "cancelled"].includes(o.state), 409, "stage");
    state = o.expired || o.state === "cancelled" ? "reconcile" : "confirmed";
  } else if (c.action === "cancel") {
    check(o.state === "held" && !o.payment && !o.expired, 409, "stage");
    state = "cancelled";
  } else {
    if (c.action === "ship") {
      check(o.state === "confirmed", 409, "stage");
      state = "shipped";
    } else {
      check(c.version === o.inspection_version, 409, "stage");
      const intake = c.action === "return";
      check(o.state === (intake ? "shipped" : "return_qc"), 409, "stage");
      const remaining = o.qty - o.restocked_qty - o.quarantined_qty;
      check(c.qty <= (intake ? remaining : o.inspection_qty), 409, "stock");
      if (c.action === "restock") await checkSpec(db, b.spec);
      const pending = o.inspection_qty + (intake ? c.qty : -c.qty);
      const released = o.restocked_qty + (c.action === "restock" ? c.qty : 0);
      const blocked = o.quarantined_qty + (c.action === "quarantine" ? c.qty : 0);
      state = pending
        ? "return_qc"
        : released + blocked < o.qty
          ? "shipped"
          : blocked
            ? "quarantined"
            : "restocked";
      await db.query(
        `update warehouse.orders set state=$1,inspection_qty=$2,restocked_qty=$3,
         quarantined_qty=$4,inspection_version=inspection_version+1 where ref=$5`,
        [state, pending, released, blocked, c.order],
      );
      return { batch: b.code, order: c.order, state, qty: c.qty, pending, released, blocked };
    }
  }
  if (["confirmed", "shipped"].includes(state)) await checkSpec(db, b.spec);
  await db.query("update warehouse.orders set state=$1 where ref=$2", [state, c.order]);
  return { batch: b.code, order: c.order, state, qty: o.qty, payment: o.payment };
}

async function sampleAction(db, scope, c) {
  if (c.action === "sendSample") {
    const unit = await one(
      db,
      `update warehouse.units u set dispatched_at=clock_timestamp()
     from warehouse.batches b,warehouse.approved_specs a
     where u.batch=b.code and b.spec=a.ref and b.stage='passed' and u.tag=$1 and u.kind='sample'
       and u.right_ref is not null and u.dispatched_at is null and ($2='ALL' or b.hub=$2) returning u.batch`,
      [c.tag, scope],
    );
    check(unit, 409, "sample");
    return { batch: unit.batch, tag: c.tag, state: "dispatched" };
  }
  await lock(db, "sample:" + c.right);
  const right = await one(
    db,
    `select state from warehouse.rights where ref=$1 and spec=$2 and buyer=$3
    and valid_until>statement_timestamp() and not exists(select 1 from warehouse.units where right_ref=$1)`,
    [c.right, c.spec, c.buyer],
  );
  check(right, 409, "right");
  const preferred = ["QLD", "NT"].includes(right.state) ? "BNE" : "SYD";
  const unit = await one(
    db,
    `select u.tag,u.batch,b.hub from warehouse.units u join warehouse.batches b on b.code=u.batch
   join warehouse.approved_specs a on a.ref=u.spec
   where u.spec=$1 and u.kind='sample' and u.right_ref is null and b.stage='passed'
   order by (b.hub=$2) desc,b.arrived_at,u.tag limit 1 for update of u`,
    [c.spec, preferred],
  );
  check(unit, 409, "sample");
  check(inScope(scope, unit.hub), 403, "warehouse");
  await db.query("update warehouse.units set right_ref=$1 where tag=$2", [c.right, unit.tag]);
  return { batch: unit.batch, tag: unit.tag, right: c.right, state: "claimed" };
}

async function execute(db, staff, scope, { requestId, data: c }) {
  await lock(db, "request:" + requestId);
  const replay = await one(
    db,
    `select e.result,e.actor=$2 and e.command=$3::jsonb and ($4='ALL' or b.hub=$4) as same
   from warehouse.events e join warehouse.batches b on b.code=e.batch where request_id=$1`,
    [requestId, staff.id, c, scope],
  );
  if (replay) {
    check(replay.same, 409, "duplicate");
    return replay.result;
  }
  const result = await (c.action === "claim" || c.action === "sendSample"
    ? sampleAction(db, scope, c)
    : c.order && c.action !== "hold"
      ? orderAction(db, scope, c)
      : batchAction(db, scope, c, staff));
  await db.query(
    "insert into warehouse.events(request_id,actor,batch,command,result) values($1,$2,$3,$4,$5)",
    [requestId, staff.id, result.batch, c, result],
  );
  return result;
}

// Internal entry for an accepted, server-validated local pilot quote. The
// caller owns the transaction. Always allocate through the normal batch lock.
export async function reservePilotStock(db, staff, hub, hold) {
  const input = command.parse({ requestId: crypto.randomUUID(), data: { ...hold, action: "hold" } });
  return execute(db, staff, hub, input);
}

export async function warehouse(db, staff, request, path) {
  const read = request.method === "GET" && path === "/api/warehouse";
  const preview = path === "/api/warehouse/estimate" && request.method === "POST";
  const write = path === "/api/warehouse" && request.method === "POST";
  const lookup = path === "/api/warehouse/labels" && request.method === "POST";
  check(read || preview || lookup || write, 404, "route");
  const payload = read ? null : await parse(request);
  await db.query(!write ? "begin isolation level repeatable read read only" : "begin");
  try {
    const user = await one(db, "select hub from warehouse.access where staff=$1", [staff.id]);
    check(user, 403, "warehouse");
    const result = read
      ? await board(db, user.hub, staff)
      : lookup
        ? await labelLookup(db, user.hub, payload)
        : preview
          ? investment(estimate.parse(payload))
          : await execute(db, staff, user.hub, command.parse(payload));
    await db.query("commit");
    return reply(result);
  } catch (err) {
    await db.query("rollback");
    if (err.code === "23505") return reply({ error: "duplicate" }, 409);
    throw err;
  }
}
