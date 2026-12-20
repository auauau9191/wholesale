import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

export async function planningScenario({ read, send, good, call, sql, people }) {
  const spec = "L-003";
  const scenarios = [{ quantity: 100, sold: 80, landed: "8.37", price: "15", selling: "1.30", setup: "10" }];
  const brief = {
    kind: "label",
    minimum: 300,
    requirements: "PRIVATE-LABEL",
    rights: "PRIVATE-RIGHTS",
    confidentiality: "PRIVATE-TERMS",
    design: "PRIVATE-DESIGN",
    from: "2027-02-01",
    until: "2027-09-01",
  };
  const plan = { action: "plan", spec, version: 0, document: { scenarios, brief } };
  const buyer = (actor = "mei") => read(actor, { tab: "plans", spec });
  for (const actor of ["lin", "review"]) {
    assert.equal((await call(actor, "expansion?tab=plans")).status, 403);
    assert.equal((await send(actor, plan)).status, 403);
  }
  await good("mei", plan);
  await good("mei", plan);
  const [own] = (await buyer()).items;
  assert.equal(own.scenarios[0].net, 24900);
  assert.deepEqual(own.document, plan.document);
  assert.equal(own.version, 1);
  assert.equal((await buyer("review2")).items[0].document, null);
  assert.deepEqual((await read("review2", { tab: "plans" })).items, []);
  assert.equal((await read("mei", { tab: "plans" })).items[0].document, undefined);
  for (const actor of ["lin", "review", "review2"])
    assert.ok(!JSON.stringify(await read(actor, { spec })).includes("PRIVATE-"));
  assert.equal((await send("review2", { ...plan, version: 1, document: null })).status, 409);
  assert.equal((await send("mei", { ...plan, version: 1, owner: people.review2 })).status, 400);
  const race = await Promise.all(
    ["one", "two"].map((requirements) =>
      send("mei", { ...plan, version: 1, document: { scenarios, brief: { ...brief, requirements } } }),
    ),
  );
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 409]);
  await sql("update warehouse.specs set status='superseded' where ref=$1", [spec]);
  assert.equal((await buyer()).items[0].active, false);
  assert.equal((await send("mei", { ...plan, version: 2 })).status, 404);
  await good("mei", { ...plan, version: 2, document: null });
  assert.equal((await call("mei", "expansion?tab=plans&spec=" + spec)).status, 404);
  await sql("update warehouse.specs set status='signed' where ref=$1", [spec]);
  assert.equal((await buyer()).items[0].document, null);
  assert.equal((await send("mei", plan)).status, 409);
  console.log(
    "PASS private cash and design plans, competing writes, retirement and clearing without stale resurrection",
  );

  const stockSpec = "L-002";
  const board = (actor = "review") => read(actor, { tab: "portfolio", spec: stockSpec });
  for (const actor of ["lin", "mei", "review2"])
    assert.equal((await call(actor, "expansion?tab=portfolio&spec=L-002")).status, 403);
  const before = await board();
  assert.equal(before.batches[0].cash, null);
  assert.equal(before.batches[0].shipped, 10);
  assert.ok(!JSON.stringify(before).includes("PRIVATE-"));
  assert.equal(before.batches[0].wholesale, 750);
  await sql("update warehouse.orders set state='return_qc',inspection_qty=1 where ref='TRAIN-1'");
  assert.equal((await board()).batches[0].shipped, 9);
  await sql("update warehouse.orders set state='shipped',inspection_qty=0 where ref='TRAIN-1'");
  await sql(
    "update warehouse.receipts set verified_at=now()+interval '1 day' where order_ref in (select 'TRAIN-'||i from generate_series(1,6)i)",
  );
  assert.equal((await board()).batches[0].shipped, null);
  await sql(
    "update warehouse.receipts set verified_at=now()-interval '1 hour' where order_ref in (select 'TRAIN-'||i from generate_series(1,6)i)",
  );
  await sql(`update warehouse.batches set costs='{"master":300,"sample":300,"ready":300,"freight":600,"duty":0,"gst":0,"storage":0,"other":0,"wholesale":750}'
      where code='AU-L-002';
    insert into warehouse.batches(code,hub,spec,shipment,origin,master,samples,ready,costs,source_batch,purchase_batch,movement,movement_note)
      values('SPLIT-002','SYD','L-002','TEST','CN',0,0,5,'{}','AU-L-002','AU-L-002','transfer','Local test');`);
  const snapshot = await board();
  assert.equal(snapshot.batches.length, 1);
  const [purchase] = snapshot.batches;
  assert.deepEqual(
    [purchase.cash, purchase.available, purchase.incoming, purchase.perReady],
    [10200, 15, 5, 340],
  );
  const proposal = {
    cycle: "monthly",
    intent: "restock",
    quantity: 12,
    reason: "Review stock coverage",
    contact: {
      reference: "TEST-CONTACT",
      contacted: "2025-12-28",
      responded: "2026-01-02",
      offer: "TEST-OFFER",
      terms: "Test terms",
    },
  };
  const recommend = {
    id: randomUUID(),
    action: "recommend",
    spec: stockSpec,
    version: 0,
    stamp: snapshot.stamp,
    proposal,
  };
  assert.equal((await send("mei", recommend)).status, 403);
  assert.equal((await send("review", { ...recommend, stamp: before.stamp })).status, 409);
  await good("review", recommend);
  await good("review", recommend);
  assert.equal((await send("review", { ...recommend, id: randomUUID() })).status, 409);
  assert.equal((await board()).items[0].days, 5);
  const decision = {
    action: "assess",
    id: randomUUID(),
    recommendation: recommend.id,
    spec: stockSpec,
    outcome: "approve",
    reason: "Reviewed stock",
  };
  await sql("update expansion.access set role='review' where staff=$1", [people.review2]);
  assert.equal((await send("review2", decision)).status, 403);
  await sql("insert into expansion.managers values($1),($2)", [people.review, people.review2]);
  assert.equal((await send("review", decision)).status, 403);
  assert.equal((await board("review2")).items[0].canDecide, true);
  await sql("update warehouse.batches set stage='qc',arrived_at=now() where code='SPLIT-002'");
  assert.equal((await board("review2")).items[0].current, false);
  assert.equal((await send("review2", decision)).status, 409);
  await good("review2", { ...decision, outcome: "return", reason: "Count changed" });
  const after = await board();
  assert.equal(after.items[0].snapshot[0].incoming, 5);
  assert.equal(after.batches[0].incoming, 0);
  const next = { ...recommend, id: randomUUID(), version: 1, stamp: after.stamp };
  await good("review", next);
  const approve = { ...decision, id: randomUUID(), recommendation: next.id };
  const decisions = await Promise.all(
    [approve, { ...approve, id: randomUUID() }].map((c) => send("review2", c)),
  );
  assert.deepEqual(decisions.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await board()).items[0].outcome, "approve");
  assert.deepEqual((await board()).batches, after.batches);
  await sql("delete from expansion.managers where staff=$1", [people.review]);
  assert.deepEqual(
    (await read("review", { tab: "portfolio" })).items.map((row) => row.outcome),
    ["approve", "return"],
  );
  const stats = (await sql("select count(*)::int n from warehouse.orders where batch='AU-L-002'")).rows[0];
  assert.equal(stats.n, 10);
  console.log(
    "PASS root batch comparisons, transfer and QC separation, changed stock, manager scope, self-review and concurrent decisions",
  );
}

export async function planningScreens({ buyer, reviewer, open, pick, button, wait, capture, read }) {
  const fill = async (p, values) => {
    for (const [name, value] of Object.entries(values)) await p.locator('[name="' + name + '"]').fill(value);
  };
  await button(buyer, "Open private plan");
  await buyer.locator("select[name=count]").selectOption("2");
  await fill(buyer, {
    quantity0: "100",
    sold0: "80",
    landed0: "8.37",
    price0: "15",
    selling0: "1.30",
    setup0: "10",
    quantity1: "200",
    sold1: "110",
    landed1: "8",
    price1: "14",
    selling1: "1",
    setup1: "50",
  });
  await buyer.locator("select[name=kind]").selectOption("packaging");
  await fill(buyer, {
    requirements: "Test paper sleeve",
    minimum: "300",
    rights: "Test rights reference",
    confidentiality: "Private test draft",
    design: "DEMO-ART-1",
    from: "2027-02-01",
    until: "2027-09-01",
  });
  await button(buyer, "Save private plan");
  await wait(buyer, "Saved cash comparison");
  await wait(buyer, "A$249.00");
  await wait(buyer, "−A$220.00");
  await capture(buyer, "cash");
  await button(buyer, "Türkçe");
  await wait(buyer, "Özel ürün talebi");
  await capture(buyer, "brief-tr");
  await button(buyer, "English");
  await button(buyer, "← Back to list");
  await button(buyer, "My plans");
  await wait(buyer, "After costs");
  await capture(buyer, "plans");
  await pick(buyer, "L-001");
  await wait(buyer, "Saved privately");
  assert.equal(await buyer.locator("input[name=design]").inputValue(), "DEMO-ART-1");
  await button(reviewer, "Catalogue");
  await pick(reviewer, "L-002");
  await button(reviewer, "Compare batches");
  await wait(reviewer, "A$3.40");
  await wait(reviewer, "5 days");
  await reviewer.locator("select[name=intent]").selectOption("restock");
  await reviewer.locator("select[name=contact]").selectOption("yes");
  await fill(reviewer, {
    quantity: "12",
    reason: "Review the next shipment",
    reference: "CONTACT-02",
    contacted: "2025-12-10",
    responded: "2025-12-12",
    terms: "Sample packaging only",
    offer: "TEST-A",
  });
  await capture(reviewer, "batches");
  await button(reviewer, "Request independent review");
  await wait(reviewer, "Review the next shipment");
  assert.equal(await reviewer.getByRole("button", { name: "Approve proposal" }).count(), 0);
  const manager = await open("review2");
  await button(manager, "Stock reviews");
  await wait(manager, "Awaiting review");
  await capture(manager, "queue");
  await pick(manager, "L-002");
  await wait(manager, "2 days");
  await manager.locator("summary").first().click();
  await button(manager, "Türkçe");
  await wait(manager, "Öneriyi onayla");
  await capture(manager, "decision-tr");
  await button(manager, "English");
  await fill(manager, { decision: "Confirmed in test" });
  await button(manager, "Approve proposal");
  await wait(manager, "Confirmed in test");
  const result = await read("review", { tab: "portfolio", spec: "L-002" });
  assert.equal(result.items[0].outcome, "approve");
  assert.equal(result.batches[0].available, 15);
  console.log(
    "PASS buyer plan comparison, packaging brief, manager queue, evidence and English/Turkish decision screens",
  );
}
