import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { evidenceScenario } from "./pilot-evidence.mjs";
import { fixture, domestic } from "./pilot-fixtures.mjs";

export async function pilotScenario({
  admin,
  people,
  call,
  write,
  batch,
  pay,
  spec,
  sample,
  plan,
  arrive,
  qc,
  ...browser
}) {
  const sql = (text, args) => admin.query(text, args);
  assert.equal((await call("mei", "pilot")).status, 403);
  await sql(
    `insert into pilot.access values ($1,'buyer','B2'),($2,'ops',null),($3,'review',null),($4,'finance',null)`,
    [people.mei, people.lin, people.review, people.review2],
  );
  await sql(`insert into pilot.businesses values ('B2','VERIFIED-B2',now(),null),('A1','OTHER',now(),null)`);
  await sql("insert into pilot.approvals values('B2',$1,'SIGN-01',now(),null)", [sample]);
  async function issue(ref, o = fixture(), version = 1, { buyer = "B2", sku = spec, tag = sample } = {}) {
    await sql(
      `insert into pilot.offers (ref,version,buyer,spec,tag,batch,quantity,written_ref,terms,issued_at,expires_at)
   values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [ref, version, buyer, sku, tag, o.batch, o.quantity, o.written_ref, o.terms, o.issued_at, o.expires_at],
    );
  }
  const data = async (actor = "review2") => {
    const response = await call(actor, "pilot");
    const result = await response.json();
    assert.equal(response.status, 200, result.error);
    return result.orders;
  };
  const get = async (ref, actor) => (await data(actor)).find((x) => x.ref === ref);
  const actors = {
    accept: "mei",
    approveRate: "review",
    inspect: "review",
    rightsReview: "review",
    cancel: "review",
    manufacture: "lin",
    correct: "lin",
    ship: "lin",
    clear: "lin",
    deliver: "lin",
  };
  function request(item, action, extra = {}, actor = actors[action] ?? "review2", requestId = randomUUID()) {
    return call(actor, "pilot", {
      ref: item.ref,
      version: item.version,
      seq: item.seq,
      requestId,
      data: { action, ...extra },
    });
  }
  const run = async (ref, action, extra = {}, actor) => {
    const result = await request(await get(ref), action, extra, actor);
    const body = await result.json();
    assert.equal(result.status, 200, ref + " " + action + " " + body.error);
    return get(ref);
  };
  const fail = async (ref, action, extra = {}, actor) => {
    const result = await request(await get(ref), action, extra, actor);
    assert.ok(
      [400, 403, 404, 409].includes(result.status),
      ref + " unexpected " + action + " " + result.status,
    );
    return (await result.json()).error;
  };
  const note = { note: "Test evidence 23" };
  async function funds(ref, kind, cents) {
    const item = await get(ref);
    const party = ["deposit", "balance", "refund"].includes(kind) ? item.buyer : item.supplier;
    const proof = ref + "-" + kind.toUpperCase();
    await sql("insert into pilot.proofs values($1,$2,$3,$4,'AUD',$5,clock_timestamp())", [
      proof,
      ref,
      kind,
      party,
      cents,
    ]);
    return run(ref, kind, { proof });
  }
  async function invoice(ref, id, change = false) {
    const { lines } = (await get(ref)).quote;
    if (change) lines[0].payee = "direct";
    await sql("insert into pilot.invoices values($1,$2,'AUD',$3,clock_timestamp())", [
      id,
      ref,
      JSON.stringify(lines),
    ]);
    return run(ref, "invoice", { invoice: id });
  }
  const report = (ref, outcome) => ({ report: ref, outcome, ...note });
  await issue("OTHER", fixture(), 1, { buyer: "A1" });
  assert.equal((await data("mei")).length, 0);
  await fail("OTHER", "accept");
  await issue("WRONG", fixture(), 1, { sku: "JUG-G-R1" });
  assert.ok((await get("WRONG")).quote.issues.includes("sample"));
  await fail("WRONG", "accept");
  const draft = fixture();
  draft.terms.charges.gst.cents = null;
  await issue("MISSING", draft);
  await fail("MISSING", "accept");
  await issue("INVALID", { ...fixture(), terms: { unexpected: "DO-NOT-SHOW" } });
  const invalid = await get("INVALID");
  assert.ok(invalid.quote.issues.includes("terms"));
  assert.equal(JSON.stringify(invalid).includes("DO-NOT-SHOW"), false);
  await fail("INVALID", "accept");
  await issue("EXPIRED", fixture(Date.now() - 3600000));
  await fail("EXPIRED", "accept");
  const expensive = fixture();
  expensive.terms.charges.freight.cents = 320000;
  Object.assign(expensive.terms.freight.benchmark, {
    minimum: 200000,
    average: 250000,
    ceiling: 275000,
    contract: 230000,
  });
  await issue("HIGH", expensive);
  assert.equal((await get("HIGH")).quote.excess, 45000);
  await fail("HIGH", "accept");
  await fail("HIGH", "approveRate", { reason: "Seasonal demand" });
  const decision = { reason: "Seasonal demand", alternative: "Second carrier unavailable" };
  await fail("HIGH", "approveRate", decision, "mei");
  const reviewed = await run("HIGH", "approveRate", decision);
  assert.deepEqual(reviewed.quote.issues, []);
  await assert.rejects(sql("update pilot.offers set quantity=5 where ref='HIGH'"), /immutable/);
  await issue("HIGH", expensive, 2);
  assert.equal((await request(reviewed, "accept")).status, 409);
  assert.ok((await get("HIGH")).quote.issues.includes("limit"));
  console.log(
    "PASS business scope, exact sample, expiry, missing costs, freight ceiling and version-bound approval",
  );

  await write({ ...plan, master: 0, samples: 0, ready: 2, batch: "LOCAL-02" });
  await arrive("LOCAL-02");
  await write(qc("LOCAL-02"));
  for (const ref of ["AU-01", "AU-02"]) await issue(ref, domestic("LOCAL-02"));
  const local = await Promise.all(["AU-01", "AU-02"].map((id) => get(id)));
  const race = await Promise.all(local.map((row) => request(row, "accept")));
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 409]);
  const au = local[race.findIndex((r) => r.ok)].ref;
  const order = (await get(au)).localOrder.ref;
  assert.equal((await batch("LOCAL-02")).available, 0);
  await fail(au, "deliver", note);
  await pay(order);
  assert.equal((await get(au)).settlement.received, 1500);
  await fail(au, "deliver", note);
  await write({ action: "confirm", order });
  await write({ action: "ship", order });
  const delivered = await run(au, "deliver", note);
  assert.equal(delivered.settlement.received, 1500);
  assert.equal(delivered.quote.direct, 500);
  assert.equal((await invoice(au, "INV-AU")).settlement.stage, "reconciled");
  await write({ action: "return", order, qty: 1, version: 0, note: "Return test" });
  assert.equal((await get(au)).settlement.stage, "reconcile");
  await write({ action: "quarantine", order, qty: 1, version: 1, note: "Quarantine test" });
  assert.equal((await get(au)).settlement.stage, "reconcile");
  console.log(
    "PASS local order shares the last-unit lock, receipt and dispatch, returns reopen reconciliation",
  );

  await issue("CN-01");
  const start = await get("CN-01", "mei");
  assert.equal(start.quote.commission, 20925);
  assert.ok(!start.review && !start.signoff && !start.quote.supplierDeposit);
  await sql("update pilot.businesses set revoked_at=now() where buyer='B2'");
  await fail("CN-01", "accept");
  await sql("update pilot.businesses set revoked_at=null where buyer='B2'");
  await fail("CN-01", "accept", {}, "lin");
  await fail("CN-01", "accept", { payable: 1 });
  const id = randomUUID();
  const pair = await Promise.all([
    request(start, "accept", {}, "mei", id),
    request(start, "accept", {}, "mei", id),
  ]);
  assert.deepEqual(
    pair.map((r) => r.status),
    [200, 200],
  );
  assert.equal((await get("CN-01")).seq, 1);
  await assert.rejects(issue("CN-01", fixture(), 2));
  const q = (await get("CN-01")).quote;
  await fail("CN-01", "deposit", { proof: "NO-FUNDS" });
  await fail("CN-01", "manufacture", note);
  await funds("CN-01", "deposit", q.deposit);
  await fail("CN-01", "supplierBalance", { proof: "EARLY" });
  await funds("CN-01", "supplierDeposit", q.supplierDeposit);
  await run("CN-01", "manufacture", note);
  await run("CN-01", "inspect", report("REPORT-1", "fail"));
  await fail("CN-01", "inspect", report("REPORT-2", "pass"));
  await fail("CN-01", "balance", { proof: "EARLY" });
  await run("CN-01", "correct", note);
  await fail("CN-01", "inspect", report("REPORT-1", "pass"));
  const passed = await run("CN-01", "inspect", report("REPORT-2", "pass"));
  assert.deepEqual(
    passed.settlement.attempts.map((x) => x.report),
    ["REPORT-1", "REPORT-2"],
  );
  await fail("CN-01", "supplierBalance", { proof: "EARLY" });
  await funds("CN-01", "balance", q.balance);
  await fail("CN-01", "supplierBalance", { proof: "CN-01-BALANCE" });
  await funds("CN-01", "supplierBalance", q.supplierBalance);
  for (const action of ["ship", "clear", "deliver"]) await run("CN-01", action, note);
  const wrong = await invoice("CN-01", "INV-MISMATCH", true);
  assert.equal(wrong.settlement.stage, "variance");
  assert.deepEqual(wrong.events.at(-1).differences, [{ key: "goods", reason: "changedPayee" }]);
  assert.equal((await get("CN-01", "mei")).events.at(-1).differences, undefined);
  const closed = await invoice("CN-01", "INV-CN-1");
  assert.equal(closed.settlement.stage, "reconciled");
  assert.equal(closed.settlement.sent + q.commission, q.goods);
  assert.equal(closed.settlement.received, q.payable);
  assert.equal(closed.settlement.remaining, 0);
  assert.deepEqual(closed.quote, q);
  await fail("CN-01", "cancel", note);
  console.log(
    "PASS frozen quote, replay, inspection history, correction, verified balance gate and invoice mismatch",
  );

  for (const [ref, paid] of [
    ["VOID-01", false],
    ["RECOVER-01", true],
  ]) {
    await issue(ref);
    await run(ref, "accept");
    await funds(ref, "deposit", q.deposit);
    if (paid) await funds(ref, "supplierDeposit", q.supplierDeposit);
    await run(ref, "manufacture", note);
    await run(ref, "inspect", report(ref + "-1", "fail"));
    await run(ref, "correct", note);
    const held = await run(ref, "inspect", report(ref + "-2", "fail"));
    assert.equal(held.settlement.stage, "failed");
    await fail(ref, "supplierDeposit", { proof: "NO-TRANSFER" });
    const cancelled = await run(ref, "cancel", note);
    assert.equal(cancelled.settlement.scheduled, 0);
    assert.equal(cancelled.settlement.voided, paid ? 0 : q.supplierDeposit);
    assert.equal(cancelled.settlement.recoveryDue, paid ? q.supplierDeposit : 0);
    assert.equal(cancelled.settlement.refundDue, q.deposit);
    await fail(ref, "manufacture", note);
    await funds(ref, "refund", q.deposit);
    await fail(ref, "refund", { proof: ref + "-REFUND" });
    if (paid) await funds(ref, "recovery", q.supplierDeposit);
    const done = await run(ref, "rightsReview", note);
    assert.equal(done.settlement.stage, "cancelled");
    assert.equal(done.settlement.rightsPending, false);
    assert.equal(done.settlement.attempts.length, 2);
  }
  assert.equal((await sql("select count(*)::int as n from warehouse.rights")).rows[0].n, 3);
  console.log(
    "PASS failed lots stay blocked, cancellation voids pending payout, flags recovery and reconciles once",
  );
  await issue("BAD-01");
  await run("BAD-01", "accept");
  for (const [proof, party, currency, amount, offset] of [
    ["WRONG-BUYER", "A1", "AUD", q.deposit, 0],
    ["WRONG-CURRENCY", "B2", "USD", q.deposit, 0],
    ["WRONG-AMOUNT", "B2", "AUD", q.deposit - 1, 0],
    ["PRE-ACCEPTANCE", "B2", "AUD", q.deposit, -3600],
  ]) {
    await sql(
      "insert into pilot.proofs values($1,'BAD-01','deposit',$2,$3,$4,clock_timestamp() + $5 * interval '1 second')",
      [proof, party, currency, amount, offset],
    );
    assert.equal(await fail("BAD-01", "deposit", { proof }), "proof");
  }
  assert.equal((await get("BAD-01")).settlement.received, 0);
  assert.equal(await fail("BAD-01", "cancel", note), "unmatched");
  console.log(
    "PASS unmatched buyer, currency, amount and pre-acceptance evidence cannot fund an order or silently clear",
  );
  await issue("EARLY-01");
  await run("EARLY-01", "accept");
  await sql(
    "insert into pilot.proofs values('PAID-TOO-EARLY','EARLY-01','supplierDeposit',$1,'AUD',$2,clock_timestamp())",
    [start.supplier, q.supplierDeposit],
  );
  await funds("EARLY-01", "deposit", q.deposit);
  assert.equal(await fail("EARLY-01", "supplierDeposit", { proof: "PAID-TOO-EARLY" }), "sequence");
  assert.equal((await get("EARLY-01")).settlement.sent, 0);
  await evidenceScenario({
    admin,
    call,
    get,
    issue,
    run,
    request,
    fail,
    au,
    q,
    supplier: start.supplier,
    note,
  });
  await issue("DEMO-01");
  const { signIn, button, wait, checkView } = browser;
  async function capture(page, name) {
    const key = "pilot-" + name;
    await checkView(page, key);
    const html = await page.evaluate(() => {
      const copy = document.documentElement.cloneNode(true);
      copy.querySelectorAll("script,link[rel=modulepreload]").forEach((n) => n.remove());
      // Keep lazy-loaded styles portable after the temporary server stops.
      for (const n of copy.querySelectorAll("link[rel=stylesheet]"))
        n.setAttribute("href", new URL(n.href, location.href).pathname);
      return "<!doctype html>" + copy.outerHTML;
    });
    writeFileSync("qa-report/field/" + key + ".html", html);
  }
  async function open(actor) {
    const page = await signIn(actor);
    page.setDefaultTimeout(10000);
    await button(page, "Order pilot");
    await page.locator(".pilot .entry").first().waitFor();
    return page;
  }
  const select = (page, ref) => page.locator(".pilot .entry").filter({ hasText: ref }).first().click();
  const buyer = await open("mei");
  await capture(buyer, "home");
  await select(buyer, "DEMO-01");
  await wait(buyer, "A$5,731.50");
  await wait(buyer, "A$4,655.00");
  await wait(buyer, "A$1,076.50");
  await capture(buyer, "buyer");
  await button(buyer, "Türkçe");
  await wait(buyer, "Toplam nakit maliyet");
  await capture(buyer, "tr");
  await button(buyer, "English");
  await button(buyer, "Accept test quote");
  await wait(buyer, "Deposit due");
  assert.equal((await get("DEMO-01")).seq, 1);
  const review = await open("review");
  await select(review, "HIGH");
  await wait(review, "Above freight ceiling");
  await review.getByText("Offer and fulfilment", { exact: true }).click();
  await wait(review, "TEST-CONTRACT-01");
  await capture(review, "review");
  await review.locator("input[name=reason]").fill("Seasonal charge");
  await review.locator("input[name=alternative]").fill("No earlier route");
  await button(review, "Review above-limit freight");
  await wait(review, "Awaiting acceptance");
  const finance = await open("review2");
  await finance.locator(".pilot-filter").click();
  await wait(finance, "Show all quotes");
  assert.equal(await finance.locator(".entry").filter({ hasText: "CN-01" }).count(), 0);
  await capture(finance, "attention");
  await select(finance, "OPEN-01");
  await wait(finance, "Dispute hold");
  await wait(finance, "OPEN-CASE");
  await capture(finance, "dispute");
  await button(finance, "← All quotes");
  await select(finance, "BAD-01");
  await wait(finance, "Party mismatch");
  await wait(finance, "Currency mismatch");
  await wait(finance, "Predates acceptance");
  await capture(finance, "exceptions");
  await button(finance, "Türkçe");
  await wait(finance, "Taraf uyuşmuyor");
  await wait(finance, "Para birimi uyuşmuyor");
  await capture(finance, "exceptions-tr");
  await button(finance, "English");
  await button(finance, "← All quotes");
  await finance.locator(".pilot-filter").click();
  await select(finance, "CN-01");
  await wait(finance, "Reconciled");
  await wait(finance, "REPORT-1");
  await wait(finance, "REPORT-2");
  await wait(finance, "Payee changed");
  await capture(finance, "ledger");
  const [download] = await Promise.all([
    finance.waitForEvent("download"),
    button(finance, "Download reconciliation (JSON)"),
  ]);
  assert.equal(download.suggestedFilename(), "Lotwise-test-CN-01-v1.json");
  const payload = JSON.parse(readFileSync(await download.path(), "utf8"));
  assert.equal(payload.snapshot.ref, "CN-01");
  assert.equal(payload.simulated, true);
  assert.equal(payload.totals.received, q.payable);
  assert.equal(payload.invoices.length, 4);
  await download.delete();
  await button(finance, "← All quotes");
  await select(finance, "VOID-01");
  await wait(finance, "Payout cancelled");
  await capture(finance, "void");
  await sql(
    "insert into pilot.proofs values('PAY-DEMO','DEMO-01','deposit','B2','AUD',$1,clock_timestamp())",
    [50000],
  );
  await button(finance, "← All quotes");
  await button(finance, "Refresh");
  await select(finance, "DEMO-01");
  await wait(finance, "Match partial payment");
  await capture(finance, "partial");
  await button(finance, "Match partial payment · PAY-DEMO");
  await wait(finance, "A$896.50");
  assert.equal((await get("DEMO-01")).settlement.received, 50000);
  await sql(
    "insert into pilot.proofs values('FINAL-DEMO','DEMO-01','deposit','B2','AUD',$1,clock_timestamp())",
    [q.deposit - 50000],
  );
  await button(finance, "Refresh");
  await button(finance, "Match transfer · FINAL-DEMO");
  await wait(finance, "Deposit verified");
  assert.equal((await get("DEMO-01")).settlement.received, q.deposit);
  console.log(
    "PASS pilot screens in English and Turkish, written acceptance, freight review, inspection history and cancellation",
  );
}
