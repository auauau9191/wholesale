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
  action: z.enum(["cancel", "confirm", "ship", "return", "restock", "quarantine"]),
  order: code,
  note: label.optional(),
});
const command = z.strictObject({
  requestId: z.uuid(),
  data: z.union([
    receive,
    order,
    z.strictObject({ action: z.literal("relabel"), batch: code, barcode, note: label }),
    z.strictObject({ action: z.literal("cost"), batch: code, costs: costFields }),
    z.strictObject({ action: z.literal("arrive"), batch: code }),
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

async function board(db, scope) {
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
      "select tag,batch,kind,right_ref,dispatched_at from warehouse.units where batch=any($1) order by tag",
      [codes],
    )
  ).rows;
  const orders = (
    await db.query(
      `select o.ref,o.buyer,o.batch,o.qty,o.amount::text,o.expires_at,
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
   where e.batch=any($1) order by e.recorded_at desc`,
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
      if (b.stage === "transit") position.incomingReady += b.ready;
    }
    b.investment = investment(b);
    b.units = [];
    b.orders = [];
    b.history = [];
    index.set(b.code, b);
  }
  for (const [group, rows] of Object.entries({ units, orders, history }))
    for (const row of rows) index.get(row.batch)[group].push(row);
  return { scope, specs: [...inventory.values()], batches, portfolio: portfolio(batches) };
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

async function batchAction(db, scope, c) {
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
  if (c.action === "relabel") return replaceLabel(db, b, c);
  if (c.action === "cost") {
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
    await db.query("update warehouse.batches set stage='qc',arrived_at=clock_timestamp() where code=$1", [
      b.code,
    ]);
    return { batch: b.code, stage: "qc" };
  }
  if (c.action === "hold") {
    check(c.spec === b.spec, 409, "spec");
    // The batch lock was acquired in the previous statement. Read a fresh
    // snapshot after contenders commit, including any newly expired holds.
    const p = await one(db, "select available from warehouse.positions where code=$1", [b.code]);
    check(p.available >= c.qty, 409, "stock");
    check(b.costs.wholesale > 0, 409, "cost");
    const r = await one(
      db,
      `insert into warehouse.orders(ref,batch,buyer,qty,amount,expires_at)
       values($1,$2,$3,$4,$5,clock_timestamp()+interval '15 minutes') returning expires_at`,
      [c.order, b.code, c.buyer, c.qty, c.qty * b.costs.wholesale],
    );
    return { batch: b.code, order: c.order, state: "held", qty: c.qty, expires: r.expires_at };
  }
  check(b.stage === "qc", 409, "stage");
  if (c.action === "pass") {
    await checkSpec(db, b.spec);
    await lock(db, "master:" + b.spec);
    const master = await one(db, "select tag from warehouse.units where spec=$1 and kind='master'", [b.spec]);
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
    const [from, to] = {
      ship: ["confirmed", "shipped"],
      return: ["shipped", "return_qc"],
      restock: ["return_qc", "restocked"],
      quarantine: ["return_qc", "quarantined"],
    }[c.action];
    check(o.state === from, 409, "stage");
    if (c.action !== "ship") check(c.note, 400, "note");
    state = to;
  }
  if (["confirmed", "shipped", "restocked"].includes(state)) await checkSpec(db, b.spec);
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
      : batchAction(db, scope, c));
  await db.query(
    "insert into warehouse.events(request_id,actor,batch,command,result) values($1,$2,$3,$4,$5)",
    [requestId, staff.id, result.batch, c, result],
  );
  return result;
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
      ? await board(db, user.hub)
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
