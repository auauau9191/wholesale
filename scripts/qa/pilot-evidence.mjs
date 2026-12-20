import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { importEvidence } from "../../pilot/evidence.js";

export async function evidenceScenario({
  admin,
  call,
  get,
  issue,
  run,
  request,
  fail,
  au,
  q,
  supplier,
  note,
}) {
  const now = async () =>
    (
      await admin.query(`select to_char(clock_timestamp() at time zone 'UTC',
    'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at`)
    ).rows[0].at;
  // Keep a different database role at the import boundary. Test auth runs
  // on the Worker connection and has no way to assume this identity.
  async function ingest(data) {
    await admin.query("set role lotwise_pilot_import");
    try {
      return await importEvidence(admin, data);
    } finally {
      await admin.query("reset role");
    }
  }
  const transfer = async (ref, id, kind, cents, party = "B2") => ({
    type: "transfer",
    ref,
    id,
    kind,
    party,
    cents,
    currency: "AUD",
    verifiedAt: await now(),
  });
  const notice = async (ref, id, kind, target) =>
    ingest({
      type: "notice",
      ref,
      id,
      kind,
      target,
      evidence: "CASE-" + id,
      verifiedAt: await now(),
    });
  const checkExport = async (ref) => {
    const response = await call("review2", "pilot/audit/" + ref);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control"), /no-store/);
    return response.json();
  };
  for (const person of ["review", "mei", "lin"]) {
    assert.equal((await call(person, "pilot/audit/CN-01")).status, 403);
    assert.ok(!(await get("BAD-01", person)).finance);
  }
  const cn = await checkExport("CN-01");
  assert.equal(cn.snapshot.terms.freight.conditions.signedRef, "TEST-CONTRACT-01");
  assert.equal(cn.totals.attempts.length, 2);
  assert.equal(cn.transfers.length, 4);
  assert.equal(cn.invoices.length, 2);
  assert.equal(cn.invoices[0].lines[0].payee, "direct");
  assert.equal(cn.invoices[1].lines[0].payee, "lotwise");
  const local = await checkExport(au);
  assert.equal(local.warehouse.quarantined, 1);
  assert.ok(local.warehouse.receipt);
  assert.ok(local.warehouse.history.some((e) => e.command.action === "return"));
  assert.equal(local.totals.stage, "reconcile");
  assert.equal((await checkExport("VOID-01")).totals.voided, q.supplierDeposit);
  await assert.rejects(ingest(await transfer(au, "NOT-LOCAL", "deposit", 1)), { code: "42501" });
  const invoice = {
    type: "invoice",
    ref: "CN-01",
    id: "COPY-REPLAY",
    currency: "AUD",
    lines: q.lines.map((line) => (line.key === "freight" ? { ...line, cents: line.cents + 10 } : line)),
    verifiedAt: await now(),
  };
  assert.equal(await ingest(invoice), "recorded");
  assert.equal(await ingest(invoice), "replayed");
  await assert.rejects(ingest({ ...invoice, lines: q.lines.slice(1) }), /different record/);
  assert.equal((await get("CN-01")).settlement.stage, "delivered");
  assert.equal((await checkExport("CN-01")).invoices.at(-1).seq, null);
  await ingest({ ...invoice, id: "CORRECTED", lines: q.lines, verifiedAt: await now() });
  assert.equal(await fail("CN-01", "invoice", { invoice: "CORRECTED" }), "invoice");
  const correction = await run("CN-01", "invoice", { invoice: invoice.id });
  assert.equal(correction.settlement.stage, "variance");
  assert.equal(correction.events.at(-1).differences[0].reason, "changedAmount");
  assert.equal((await run("CN-01", "invoice", { invoice: "CORRECTED" })).settlement.stage, "reconciled");
  console.log(
    "PASS finance-only export includes returns and QC, late invoices reopen in order without skipping a variance",
  );

  const ref = "PART-01";
  await issue(ref);
  await run(ref, "accept");
  const first = await transfer(ref, "FIRST-PART", "deposit", 50000);
  assert.equal(await ingest(first), "recorded");
  assert.equal(await ingest(first), "replayed");
  await assert.rejects(ingest({ ...first, cents: 2 }), /different record/);
  await assert.rejects(ingest({ ...first, id: "INVALID-AMOUNT", cents: 1.23 }));
  await assert.rejects(ingest({ ...first, id: "INVALID-SHAPE", approved: true }));
  assert.equal(await fail(ref, "deposit", { proof: first.id }), "proof");
  const item = await get(ref);
  const part = { proof: first.id, partial: true };
  const key = randomUUID();
  const retry = () => request(item, "deposit", part, "review2", key);
  assert.deepEqual(
    (await Promise.all([retry(), retry()])).map((r) => r.status),
    [200, 200],
  );
  assert.equal((await get(ref)).settlement.received, 50000);
  assert.equal((await get(ref)).settlement.scheduled, 0);
  await fail(ref, "manufacture", note);
  await fail(ref, "deposit", part);
  await assert.rejects(notice(ref, "REJECT-USED", "misassigned", first.id), /Only unmatched/);
  await ingest(await transfer(ref, "TOO-MUCH", "deposit", q.deposit));
  assert.equal((await get(ref)).finance.pending[0].reason, "excessPayment");
  await fail(ref, "deposit", { proof: "TOO-MUCH", partial: true });
  await assert.rejects(notice("CN-01", "REJECT-CROSS", "misassigned", "TOO-MUCH"), /Only unmatched/);
  await notice(ref, "MISFILED", "misassigned", "TOO-MUCH");
  await fail(ref, "deposit", { proof: "TOO-MUCH" });
  await ingest(await transfer(ref, "PART-END", "deposit", q.deposit - 50000));
  await fail(ref, "deposit", { proof: "PART-END", partial: true });
  const paid = await run(ref, "deposit", { proof: "PART-END" });
  assert.equal(paid.settlement.received, q.deposit);
  assert.equal(paid.settlement.scheduled, q.supplierDeposit);
  await ingest(await transfer(ref, "PAYOUT-A", "supplierDeposit", 10000, supplier));
  const out = await run(ref, "supplierDeposit", { proof: "PAYOUT-A", partial: true });
  assert.equal(out.settlement.scheduled, q.supplierDeposit - 10000);
  await notice(ref, "HOLD-1", "dispute");
  await notice(ref, "HOLD-2", "dispute");
  await fail(ref, "manufacture", note);
  await fail(ref, "cancel", note);
  await assert.rejects(notice("CN-01", "WRONG-CLOSE", "release", "HOLD-1"), /earlier dispute/);
  await notice(ref, "CLEAR-A", "release", "HOLD-1");
  assert.equal((await get(ref)).settlement.disputes, 1);
  assert.deepEqual((await get(ref)).actions, []);
  await notice(ref, "CLEAR-B", "release", "HOLD-2");
  const cancelled = await run(ref, "cancel", note);
  assert.equal(cancelled.settlement.voided, q.supplierDeposit - 10000);
  assert.equal(cancelled.settlement.recoveryDue, 10000);
  assert.equal(cancelled.settlement.refundDue, q.deposit);
  await ingest(await transfer(ref, "REFUND-A", "refund", 12345));
  const partial = await run(ref, "refund", { proof: "REFUND-A", partial: true });
  assert.equal(partial.settlement.refundDue, q.deposit - 12345);
  await ingest(await transfer(ref, "REFUND-B", "refund", q.deposit - 12345));
  await run(ref, "refund", { proof: "REFUND-B" });
  await ingest(await transfer(ref, "RECOVERY-A", "recovery", 10000, supplier));
  await run(ref, "recovery", { proof: "RECOVERY-A" });
  assert.equal((await run(ref, "rightsReview", note)).settlement.stage, "cancelled");
  const audit = await checkExport(ref);
  assert.equal(audit.notices.length, 5);
  assert.equal(audit.transfers.length, 7);
  assert.equal(audit.transfers.filter((p) => p.seq).length, 6);
  assert.equal(audit.totals.refunded, q.deposit);
  assert.equal(audit.totals.recovered, 10000);
  assert.ok(!JSON.stringify(await get(ref, "mei")).includes("MISFILED"));
  assert.ok(!JSON.stringify(await get(ref, "mei")).includes("TEST-CONTRACT"));
  console.log(
    "PASS independent evidence import, conflicting retry, split deposit and refund, holds, recovery and void",
  );

  await issue("SHORT-01");
  await run("SHORT-01", "accept");
  await ingest(await transfer("SHORT-01", "SHORT-A", "deposit", 1));
  await run("SHORT-01", "deposit", { proof: "SHORT-A", partial: true });
  const short = await run("SHORT-01", "cancel", note);
  assert.equal(short.settlement.refundDue, 1);
  assert.equal(short.settlement.voided, 0);
  assert.equal(short.settlement.recoveryDue, 0);
  await notice("RECOVER-01", "LATE-DISPUTE", "dispute");
  assert.equal((await get("RECOVER-01")).settlement.stage, "disputed");
  await notice("RECOVER-01", "LATE-RELEASE", "release", "LATE-DISPUTE");
  assert.equal((await get("RECOVER-01")).settlement.stage, "cancelled");
  await issue("OPEN-01");
  await run("OPEN-01", "accept");
  await notice("OPEN-01", "OPEN-CASE", "dispute");
  console.log(
    "PASS one-cent cancellation accounts only for actual funds and a late dispute reopens the case",
  );
}
