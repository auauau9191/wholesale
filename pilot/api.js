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
      partial: z.literal(true).optional(),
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
     w.state as local_state,w.inspection_version,w.inspection_qty,w.restocked_qty,w.quarantined_qty,w.expires_at as hold_end,wr.event_ref as receipt,wr.verified_at as receipt_at,
     coalesce((select jsonb_agg(jsonb_build_object('command',e.command,'seq',e.seq,'result',e.result,
       'recorded_at',e.recorded_at,'actor',staff.code) order by e.seq) from pilot.events e
       join field.staff staff on staff.id=e.actor where e.ref=o.ref and e.version=o.version),'[]') as events,
     coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'verifiedAt',i.verified_at,
         'currency',i.currency) order by i.verified_at,i.id)
       from pilot.invoices i where i.ref=o.ref and i.verified_at<=statement_timestamp()
       and not exists(select 1 from pilot.events ev where ev.invoice=i.id)),'[]') as invoices,
     coalesce((select jsonb_agg(n order by n.verified_at,n.id) from pilot.notices n
       where n.ref=o.ref),'[]') as notices,
     coalesce((select jsonb_agg(jsonb_build_object(
       'id',f.id,'kind',f.kind,'party',f.party,'currency',f.currency,'amount',f.amount::text,
       'verifiedAt',f.verified_at,'accepted',f.verified_at>=ac.accepted_at,
       'inSequence',not exists(select 1 from pilot.events prior where prior.ref=o.ref and
          prior.recorded_at>f.verified_at and prior.command->>'action'=any(case f.kind
            when 'supplierDeposit' then array['deposit']
            when 'supplierBalance' then array['supplierDeposit','inspect','balance']
            when 'refund' then array['cancel'] when 'recovery' then array['cancel']
            else array[]::text[] end))) order by f.verified_at,f.id)
       from pilot.proofs f where f.ref=o.ref and f.verified_at<=statement_timestamp()
       and not exists(select 1 from pilot.events ev where ev.proof=f.id)
       and not exists(select 1 from pilot.notices n where n.kind='misassigned' and n.target=f.id)),'[]') as pending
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
        inspection: row.inspection_qty,
        restocked: row.restocked_qty,
        quarantined: row.quarantined_qty,
        stage:
          row.local_state === "cancelled" && row.receipt
            ? "reconcile"
            : row.local_state === "held" && row.hold_end <= row.now
              ? row.receipt
                ? "reconcile"
                : "expired"
              : row.local_state,
        // The exact warehouse receipt is evidence of payment even before
        // confirmation. Fulfilment still requires the warehouse state.
        funded: !!row.receipt,
      }
    : null;
  const released = new Set(row.notices.filter((n) => n.kind === "release").map((n) => n.target));
  const disputes = row.notices.filter((n) => n.kind === "dispute" && !released.has(n.id));
  const ledger = settlement({
    quote: q,
    events: row.events,
    accepted,
    active,
    localOrder,
    unmatched: row.pending.length,
    disputes: disputes.length,
    invoices: row.invoices.length,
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
  const pending = row.pending.map((proof) => transferStatus(proof, snapshot, ledger));
  return { row, ledger, snapshot, localOrder, actions, pending };
}

function transferStatus(proof, snapshot, ledger) {
  const { id, kind, party, currency, verifiedAt } = proof;
  const supplier = ["supplierDeposit", "supplierBalance", "recovery"].includes(kind);
  const amount = Number(proof.amount);
  const due = expectedProof(kind, ledger);
  const reason = !proof.accepted
    ? "tooEarly"
    : currency !== "AUD"
      ? "currency"
      : party !== (supplier ? snapshot.supplier : snapshot.buyer)
        ? "party"
        : !proof.inSequence
          ? "sequence"
          : !ledger.allowed.finance.includes(kind) || !due
            ? "unavailable"
            : !Number.isSafeInteger(amount) || amount > due
              ? "excessPayment"
              : amount < due
                ? "part"
                : "exact";
  return {
    id,
    kind,
    verifiedAt,
    currency,
    amount: proof.amount,
    reason,
    due,
    match: ["part", "exact"].includes(reason)
      ? { action: kind, proof: id, ...(reason === "part" ? { partial: true } : {}) }
      : null,
  };
}

function attention(ctx) {
  const { row, ledger, pending, actions, snapshot, localOrder } = ctx;
  if (ledger.disputes) return "reviewDispute";
  if (localOrder?.returned) return "reviewReturn";
  if (pending.length) return "reviewTransfers";
  if (row.invoices.length || ledger.stage === "variance") return "reviewInvoice";
  if (ledger.stage === "cancelling") return "reviewCancel";
  if (ledger.stage === "reconcile") return "reviewReceipt";
  if (
    ledger.outstanding &&
    actions.some((a) => ledger.outstanding[a] > 0 && ledger.outstanding[a] < snapshot.quote[a])
  )
    return "part";
  return null;
}

function visible(ctx, role) {
  const { row, snapshot: s, localOrder, actions, ledger, pending } = ctx;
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
        exclusions: f.conditions?.exclusions,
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
    finance:
      role === "finance"
        ? {
            pending,
            notices: row.notices,
            invoices: row.invoices,
            attention: attention(ctx),
          }
        : undefined,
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
    const proof = ctx.pending.find((p) => p.id === c.proof && p.kind === c.action);
    check(proof, 409, "proof");
    check(proof.reason !== "sequence", 409, "sequence");
    check(proof.reason === (c.partial ? "part" : "exact"), 409, "proof");
    const cents = Number(proof.amount);
    return { cents, verified: proof.verifiedAt, left: proof.due - cents };
  }
  if (c.action === "invoice") {
    check(row.invoices[0]?.id === c.invoice, 409, "invoice");
    const invoice = await one(
      db,
      `select i.*, i.verified_at>=a.accepted_at and not exists(
        select 1 from pilot.invoices later join pilot.events e on e.invoice=later.id
        where later.ref=i.ref and later.verified_at>i.verified_at
      ) as in_sequence from pilot.invoices i join pilot.accepted a using(ref)
      where i.id=$1 and i.ref=$2 and i.verified_at<=clock_timestamp()`,
      [c.invoice, s.ref],
    );
    check(invoice, 409, "invoice");
    check(q.local ? localOrder?.stage === "shipped" : l.sent === q.goods - q.commission, 409, "sequence");
    const differences = invoiceDifferences(q, invoice.lines);
    if (invoice.currency !== "AUD") differences.push({ reason: "currency" });
    if (!invoice.in_sequence) differences.push({ reason: "lateInvoice" });
    return { matched: differences.length === 0, differences };
  }
  if (c.action === "inspect") return { attempt: l.attempts.length + 1 };
  if (c.action === "cancel") {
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
  if (data.action === "cancel" && user.role === "review") check(!ctx.ledger.unmatched, 409, "unmatched");
  check(ctx.actions.includes(data.action), 409, "sequence");
  const result = await action(db, staff, ctx, data);
  await db.query(
    `insert into pilot.events(request_id,ref,version,seq,actor,command,result,proof,invoice)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [requestId, ref, version, seq + 1, staff.id, data, result, data.proof ?? null, data.invoice ?? null],
  );
  return { ref, version, seq: seq + 1 };
}

// Single consistent read for finance. Include the original invoice lines
// and warehouse history even when a later correction changed the outcome.
async function audit(db, user, ref) {
  check(user.role === "finance", 403, "pilot");
  const [ctx] = await load(db, user, ref);
  check(ctx?.row.accepted_at, 404, "missing");
  const { row, snapshot, ledger, localOrder, pending } = ctx;
  const { allowed, ...totals } = ledger;
  const proof = await db.query(
    `select p.id,p.kind,p.party,p.currency,p.amount::text as cents,p.verified_at,e.seq
    from pilot.proofs p left join pilot.events e on e.proof=p.id
    where p.ref=$1 and p.verified_at<=statement_timestamp() order by p.verified_at,p.id`,
    [ref],
  );
  const invoices = await db.query(
    `select i.id,i.currency,i.verified_at,i.lines,e.seq from pilot.invoices i
    left join pilot.events e on e.invoice=i.id where i.ref=$1 and i.verified_at<=statement_timestamp()
    order by e.seq nulls last,i.verified_at,i.id`,
    [ref],
  );
  const warehouse = localOrder
    ? {
        ...localOrder,
        receipt: row.receipt,
        verifiedAt: row.receipt_at,
        history: (
          await db.query(
            `select e.command,e.result,e.recorded_at,s.code as actor
      from warehouse.events e join field.staff s on s.id=e.actor
      where e.command->>'order'=$1 order by e.recorded_at,e.request_id`,
            [row.local_order],
          )
        ).rows,
      }
    : null;
  return {
    format: "lotwise-rehearsal-1",
    simulated: true,
    generatedAt: row.now,
    acceptedAt: row.accepted_at,
    snapshot,
    totals,
    events: row.events,
    transfers: proof.rows,
    pending,
    notices: row.notices,
    invoices: invoices.rows,
    warehouse,
  };
}

export async function pilot(db, staff, request, path) {
  const read = request.method === "GET";
  const exportRef = read && path.match(/^\/api\/pilot\/audit\/([A-Z0-9-]{2,24})$/)?.[1];
  check(exportRef || (path === "/api/pilot" && (read || request.method === "POST")), 404, "route");
  const input = read ? null : command.parse(await parse(request));
  await db.query(read ? "begin isolation level repeatable read read only" : "begin");
  try {
    const user = await one(db, "select role,buyer from pilot.access where staff=$1", [staff.id]);
    check(user, 403, "pilot");
    const data = exportRef
      ? await audit(db, user, exportRef)
      : read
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
