import { z } from "zod";
import { check, parse, reply } from "../field/media.js";
import { reservePilotStock } from "../warehouse/api.js";
import { invoiceDifferences, priceOffer } from "./quote.js";
import { settlement, expectedProof } from "./settlement.js";

const code = z.string().regex(/^[A-Z0-9-]{2,48}$/);
const note = z.string().trim().min(2).max(180);
const command = z.strictObject({
  requestId: z.uuid(),
  ref: code,
  version: z.int().positive(),
  seq: z.int().nonnegative(),
  data: z.union([
    z.strictObject({ action: z.literal("accept") }),
    z.strictObject({ action: z.literal("approveRate"), reason: note, alternative: note }),
    z.strictObject({
      action: z.enum(["deposit", "balance", "supplierDeposit", "supplierBalance", "refund", "recovery"]),
      proof: code,
    }),
    z.strictObject({
      action: z.enum(["manufacture", "correct", "ship", "clear", "deliver", "cancel", "rightsReview"]),
      note,
    }),
    z.strictObject({ action: z.literal("inspect"), report: code, outcome: z.enum(["fail", "pass"]), note }),
    z.strictObject({ action: z.literal("invoice"), invoice: code }),
  ]),
});
const one = async (db, sql, args) => (await db.query(sql, args)).rows[0];
const lock = (db, key) => db.query("select pg_advisory_xact_lock(hashtextextended($1,0))", [key]);

// Show only current written versions and keep the accepted copy even if an
// underlying sample or specification later loses approval.
async function load(db, user, ref = null) {
  const { rows } = await db.query(
    `
   with latest as (
     select distinct on (ref) * from pilot.offers
     where ($1::text is null or buyer=$1) and ($2::text is null or ref=$2)
     order by ref,version desc
   )
   select o.*, statement_timestamp() as now,
     b.evidence,b.approved_at<=statement_timestamp() and b.revoked_at is null as approved,
     a.decision_ref, a.approved_at<=statement_timestamp() and a.approved_at>=u.dispatched_at
        and a.revoked_at is null and u.kind='sample' and u.spec=o.spec and r.buyer=o.buyer as sampled,
     s.name,s.product_code,s.supplier_code,s.variant,s.revision,s.signed_on,s.document_ref,
     p.hub,p.available,p.spec as batch_spec,p.costs->>'wholesale' as local_price,
     ac.snapshot,ac.local_order,ac.accepted_at,
     w.state as local_state,w.inspection_version,w.expires_at as hold_end,wr.event_ref as receipt,wr.verified_at as receipt_at,
     coalesce((select jsonb_agg(jsonb_build_object('command',e.command,'seq',e.seq,'result',e.result,
       'recorded_at',e.recorded_at,'actor',staff.code) order by e.seq) from pilot.events e
       join field.staff staff on staff.id=e.actor where e.ref=o.ref and e.version=o.version),'[]') as events,
     (select count(*)::int from pilot.proofs f where f.ref=o.ref and f.verified_at<=statement_timestamp()
       and not exists(select 1 from pilot.events ev where ev.proof=f.id)) as unmatched
   from latest o join pilot.businesses b on b.buyer=o.buyer
   left join pilot.approvals a on a.buyer=o.buyer and a.tag=o.tag
   left join warehouse.units u on u.tag=a.tag
   left join warehouse.rights r on r.ref=u.right_ref
   left join warehouse.approved_specs s on s.ref=o.spec
   left join warehouse.positions p on p.code=o.batch
   left join pilot.accepted ac on ac.ref=o.ref
   left join warehouse.orders w on w.ref=ac.local_order
   left join warehouse.receipts wr on wr.order_ref=w.ref and wr.verified_at<=statement_timestamp()
   order by o.ref`,
    [user.buyer, ref],
  );
  return rows.map((row) => project(row, user));
}

function project(row, user) {
  const accepted = !!row.snapshot;
  const active = !!(row.approved && row.sampled && row.product_code);
  const reviewed = row.events.some((e) => e.command.action === "approveRate");
  let q;
  try {
    q = row.snapshot?.quote ?? priceOffer(row, +row.now, reviewed);
  } catch (error) {
    if (accepted || !(error instanceof z.ZodError)) throw error;
    // A rejected import is visible but never actionable, and cannot break
    // access to the other orders or leak free-form provider data.
    q = { local: !!row.batch, quantity: row.quantity, cash: null, issues: ["terms"], lines: [] };
  }
  if (!accepted) {
    if (!row.approved) q.issues.push("business");
    if (!row.sampled) q.issues.push("sample");
    if (!row.product_code) q.issues.push("spec");
    if (
      row.batch &&
      (row.batch_spec !== row.spec ||
        row.available < q.quantity ||
        !(Number(row.local_price) > 0) ||
        Number(row.local_price) * q.quantity !== q.goods)
    )
      q.issues.push("stock");
  }
  const localOrder = row.local_order
    ? {
        ref: row.local_order,
        expires: row.hold_end,
        returned: row.inspection_version > 0,
        stage:
          row.local_state === "cancelled" && row.receipt
            ? "reconcile"
            : row.local_state === "held" && row.hold_end <= row.now
              ? row.receipt
                ? "reconcile"
                : "expired"
              : row.local_state,
        funded:
          !!row.receipt &&
          ["confirmed", "shipped", "return_qc", "restocked", "quarantined"].includes(row.local_state),
      }
    : null;
  const ledger = settlement({
    quote: q,
    events: row.events,
    accepted,
    active,
    localOrder,
    unmatched: row.unmatched,
  });
  const snapshot = row.snapshot ?? {
    quote: q,
    ref: row.ref,
    version: row.version,
    buyer: row.buyer,
    spec: row.spec,
    tag: row.tag,
    batch: row.batch,
    name: row.name,
    product: row.product_code,
    supplier: row.supplier_code,
    variant: row.variant,
    revision: row.revision,
    written: row.written_ref,
    issued: row.issued_at,
    expires: row.expires_at,
    terms: q.issues.includes("terms") ? {} : row.terms,
    signoff: row.document_ref,
    signed: row.signed_on,
    sampleDecision: row.decision_ref,
    business: row.evidence,
  };
  const actions = ledger.allowed[user.role];
  return { row, ledger, snapshot, localOrder, actions };
}

function visible({ row, snapshot: s, localOrder, actions, ledger }, role) {
  const { allowed, ...summary } = ledger;
  const buyer = role === "buyer";
  const events = row.events.map((e) =>
    buyer
      ? {
          action: e.command.action,
          at: e.recorded_at,
          attempt: e.result.attempt,
          outcome: e.command.outcome,
          matched: e.result.matched,
        }
      : { ...e.command, actor: e.actor, at: e.recorded_at, ...e.result },
  );
  // Expose the commission and its basis, never the private partner agreement,
  // settlement references, other buyers, or approval documents.
  const { signoff, business, sampleDecision, terms, ...base } = s;
  const f = terms.freight;
  const freight = f
    ? {
        from: f.lane.from,
        to: f.lane.to,
        method: f.lane.method,
        load: f.lane.load,
        term: f.lane.term,
        updated: f.updated,
        validUntil: f.validUntil,
        deliveryDays: f.deliveryDays,
        included: f.included,
        extras: f.extras,
      }
    : null;
  const { supplierDeposit, supplierBalance, excess, ...buyerQuote } = s.quote;
  return {
    ...base,
    quote: buyer ? buyerQuote : s.quote,
    freight,
    review: buyer ? undefined : { customs: terms.customs, freight: f },
    acceptedAt: row.accepted_at,
    seq: row.events.length,
    localOrder,
    events,
    actions,
    settlement: buyer
      ? {
          stage: summary.stage,
          received: summary.received,
          remaining: summary.remaining,
          refunded: summary.refunded,
          refundDue: summary.refundDue,
        }
      : summary,
  };
}

async function action(db, staff, ctx, c) {
  const { snapshot: s, ledger: l, row, localOrder } = ctx;
  const q = s.quote;
  if (c.action === "accept") {
    let order = null;
    if (q.local) {
      order = "P3-" + row.ref;
      await reservePilotStock(db, staff, row.hub, {
        batch: row.batch,
        spec: row.spec,
        qty: q.quantity,
        buyer: row.buyer,
        order,
      });
      const held = await one(db, "select amount from warehouse.orders where ref=$1", [order]);
      check(Number(held.amount) === q.payable, 409, "stock");
    }
    // Re-read the database clock after any wait for the last unit.
    const current = await one(db, "select clock_timestamp() as now");
    check(
      !priceOffer(
        row,
        +current.now,
        row.events.some((e) => e.command.action === "approveRate"),
      ).issues.length,
      409,
      "expired",
    );
    await db.query(
      `insert into pilot.accepted(ref,version,buyer,snapshot,local_order,accepted_by)
       values ($1,$2,$3,$4,$5,$6)`,
      [s.ref, s.version, s.buyer, s, order, staff.id],
    );
    return { payable: q.payable };
  }
  if (c.proof) {
    // Compare timestamps in Postgres, preserving sub-millisecond ordering.
    const prerequisites =
      {
        supplierDeposit: ["deposit"],
        supplierBalance: ["supplierDeposit", "inspect", "balance"],
        recovery: ["cancel"],
        refund: ["cancel"],
      }[c.action] ?? [];
    const proof = await one(
      db,
      `select p.*, not exists (
        select 1 from pilot.events e where e.ref=p.ref and e.command->>'action'=any($4::text[])
        and e.recorded_at>p.verified_at
      ) as in_sequence
      from pilot.proofs p join pilot.accepted a using(ref)
      where p.id=$1 and p.ref=$2 and p.kind=$3 and p.verified_at>=a.accepted_at
        and p.verified_at<=clock_timestamp() and p.currency='AUD'`,
      [c.proof, s.ref, c.action, prerequisites],
    );
    const supplier = ["supplierDeposit", "supplierBalance", "recovery"].includes(c.action);
    const cents = expectedProof(c.action, q, l);
    check(
      proof && proof.party === (supplier ? s.supplier : s.buyer) && Number(proof.amount) === cents,
      409,
      "proof",
    );
    check(proof.in_sequence, 409, "sequence");
    return { cents, verified: proof.verified_at };
  }
  if (c.action === "invoice") {
    const invoice = await one(
      db,
      `select * from pilot.invoices where id=$1 and ref=$2 and currency='AUD'
      and verified_at>=(select accepted_at from pilot.accepted where ref=$2)
      and verified_at<=clock_timestamp()`,
      [c.invoice, s.ref],
    );
    check(invoice, 409, "invoice");
    check(q.local ? localOrder?.stage === "shipped" : l.sent === q.goods - q.commission, 409, "sequence");
    const differences = invoiceDifferences(q, invoice.lines);
    return { matched: differences.length === 0, differences };
  }
  if (c.action === "inspect") return { attempt: l.attempts.length + 1 };
  if (c.action === "cancel") {
    check(!row.unmatched, 409, "unmatched");
    return { voided: l.scheduled, refundDue: l.received, recoveryDue: l.sent };
  }
  return {};
}

async function execute(db, staff, user, input) {
  const { ref, version, seq, data, requestId } = input;
  await lock(db, "pilot-request:" + requestId);
  await lock(db, "pilot:" + ref);
  const [ctx] = await load(db, user, ref);
  check(ctx, 404, "missing");
  const previous = await one(
    db,
    `select ref,version,seq,actor=$2 and ref=$3 and version=$4 and seq=$5
   and command=$6::jsonb as same from pilot.events where request_id=$1`,
    [requestId, staff.id, ref, version, seq + 1, data],
  );
  if (previous) {
    check(previous.same, 409, "duplicate");
    return { ref, version, seq: previous.seq };
  }
  check(version === ctx.row.version && seq === ctx.row.events.length, 409, "stale");
  check(ctx.actions.includes(data.action), 409, "sequence");
  const result = await action(db, staff, ctx, data);
  await db.query(
    `insert into pilot.events(request_id,ref,version,seq,actor,command,result,proof,invoice)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [requestId, ref, version, seq + 1, staff.id, data, result, data.proof ?? null, data.invoice ?? null],
  );
  return { ref, version, seq: seq + 1 };
}

export async function pilot(db, staff, request, path) {
  const read = request.method === "GET";
  check(path === "/api/pilot" && (read || request.method === "POST"), 404, "route");
  const input = read ? null : command.parse(await parse(request));
  await db.query(read ? "begin isolation level repeatable read read only" : "begin");
  try {
    const user = await one(db, "select role,buyer from pilot.access where staff=$1", [staff.id]);
    check(user, 403, "pilot");
    const data = read
      ? { role: user.role, orders: (await load(db, user)).map((ctx) => visible(ctx, user.role)) }
      : await execute(db, staff, user, input);
    await db.query("commit");
    return reply(data);
  } catch (err) {
    await db.query("rollback");
    if (err.code === "23505") return reply({ error: "duplicate" }, 409);
    throw err;
  }
}
