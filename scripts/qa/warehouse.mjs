import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

export async function warehouseScenario({ admin, people, call, signIn, button, wait, checkView }) {
  const request = (data, actor = "lin", requestId = randomUUID()) =>
    call(actor, "warehouse", { requestId, data });
  const write = async (data, actor, requestId) => {
    const r = await request(data, actor, requestId);
    const response = await r.json();
    assert.equal(r.status, 200, JSON.stringify({ action: data.action, response }));
    return response;
  };
  const fail = async (data, error, actor) => {
    const r = await request(data, actor);
    assert.ok(r.status >= 400 && r.status < 500, "unexpected " + r.status);
    assert.equal((await r.json()).error, error);
  };
  const board = async (actor = "lin") => {
    const r = await call(actor, "warehouse");
    assert.equal(r.status, 200);
    return r.json();
  };
  const batch = async (code) => (await board()).batches.find((x) => x.code === code);
  assert.equal((await call("lin", "warehouse")).status, 403);
  await admin.query("insert into warehouse.access(staff,hub) values ($1,'ALL'),($2,'BNE')", [
    people.lin,
    people.mei,
  ]);
  const {
    rows: [source],
  } = await admin.query(
    "select product from field.units u join field.supplier_visits l on l.visit=u.visit order by product_number limit 1",
  );
  for (const [ref, variant, revision, status] of [
    ["JUG-B-R1", "Blue", "R1", "signed"],
    ["JUG-B-R2", "Blue", "R2", "draft"],
    ["JUG-G-R1", "Green", "R1", "signed"],
  ]) {
    await admin.query(
      "insert into warehouse.specs(ref,product,variant,revision,signed_on,document_ref,status) values($1,$2,$3,$4,current_date,$5,$6)",
      [ref, source.product, variant, revision, "fixture-" + ref, status],
    );
  }
  const spec = "JUG-B-R1",
    green = "JUG-G-R1";
  const costs = {
    ready: 400,
    master: 500,
    sample: 450,
    freight: 1800,
    duty: 300,
    gst: 1200,
    storage: 400,
    other: 0,
    wholesale: 750,
  };
  const plan = {
    action: "plan",
    spec,
    batch: "BNE-001",
    hub: "BNE",
    master: 1,
    samples: 1,
    ready: 500,
    costs,
    origin: "CN",
    shipment: "TEST-01",
  };
  const hold = (order, qty, batch = plan.batch) => ({
    action: "hold",
    batch,
    order,
    qty,
    buyer: "BUYER-A",
    spec,
  });
  const qc = (batch, action = "pass") => ({ batch, action, note: "Checked against the signed test sheet" });
  const arrive = (batch) => write({ batch, action: "arrive" });
  assert.equal((await board()).specs.length, 2);
  async function totals(ref, actor = "lin") {
    const row = (await board(actor)).specs.find((s) => s.ref === ref);
    assert.equal("document_ref" in row, false);
    return [row.available, row.free, row.incomingReady];
  }
  assert.deepEqual(await totals(green), [0, 0, 0]);
  await fail({ ...plan, spec: "JUG-B-R2" }, "spec");
  await fail({ ...plan, hub: "SYD" }, "warehouse", "mei");
  const key = randomUUID();
  const receipt = await write(plan, "lin", key);
  assert.deepEqual(await write(plan, "lin", key), receipt);
  await fail(plan, "duplicate");
  assert.equal((await batch(plan.batch)).investment.cash, 204650);
  assert.deepEqual(await totals(spec), [0, 0, 500]);
  await fail(hold("FIRST", 1), "stock");
  await fail(qc(plan.batch), "stage");
  await arrive(plan.batch);
  await fail(hold("FIRST", 1), "stock");
  await write(qc(plan.batch));
  const first = await batch(plan.batch);
  assert.deepEqual([first.available, first.sealed, first.free], [500, 1, 1]);
  assert.equal(first.history.length, 3);
  await fail({ ...hold("WRONG", 1), spec: green }, "spec");
  await fail({ action: "sendSample", tag: "BNE-001-M" }, "sample");
  await write({ ...plan, batch: "BAD", master: 0, ready: 12, samples: 0 });
  await arrive("BAD");
  await write(qc("BAD", "block"));
  await fail(hold("BAD-QC", 1, "BAD"), "stock");
  await write({ ...plan, batch: "NO-MASTER", master: 0, spec: green });
  await arrive("NO-MASTER");
  await fail(qc("NO-MASTER"), "master");
  await write({
    ...plan,
    batch: "SYD-001",
    hub: "SYD",
    ready: 1,
    master: 0,
    costs: { ...costs, duty: null },
  });
  assert.equal((await board()).portfolio.missing, 1);
  await write({ batch: "SYD-001", action: "cost", costs });
  await fail({ batch: "SYD-001", action: "cost", costs: { ...costs, wholesale: 5 } }, "cost");
  await arrive("SYD-001");
  await write(qc("SYD-001"));
  assert.equal(
    (await board("mei")).batches.some((x) => x.hub === "SYD"),
    false,
  );
  await fail(hold("CROSS", 1, "SYD-001"), "batch", "mei");
  assert.deepEqual(await totals(spec), [501, 2, 0]);
  assert.deepEqual(await totals(spec, "mei"), [500, 1, 0]);
  assert.deepEqual(await totals(green), [0, 0, 0]);
  assert.equal((await board()).portfolio.products.length, 1);
  console.log("PASS signed specifications, stock separation, QC, hub isolation, replay and opening costs");
  const race = await Promise.all(
    ["ONE", "TWO"].map((buyer) => request({ ...hold("ORDER-" + buyer, 1, "SYD-001"), buyer })),
  );
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 409]);
  const winner = (await race.find((r) => r.ok).json()).order;
  assert.equal((await batch("SYD-001")).available, 0);
  const pay = (ref) =>
    admin.query(
      "insert into warehouse.receipts(event_ref,order_ref,buyer,amount,verified_at) select $1,ref,buyer,amount,clock_timestamp() from warehouse.orders where ref=$2",
      ["VERIFIED-" + ref, ref],
    );
  await fail({ action: "confirm", order: winner }, "payment");
  await admin.query(
    "update warehouse.orders set expires_at=clock_timestamp()-interval '1 second' where ref=$1",
    [winner],
  );
  assert.equal((await batch("SYD-001")).available, 1);
  await write(hold("NEXT-ORDER", 1, "SYD-001"));
  await pay(winner);
  assert.equal((await write({ action: "confirm", order: winner })).state, "reconcile");
  assert.equal((await batch("SYD-001")).available, 0);
  await write({ action: "cancel", order: "NEXT-ORDER" });
  await fail({ action: "cancel", order: "NEXT-ORDER" }, "stage");
  assert.equal((await batch("SYD-001")).available, 1);
  await write(hold("FIRST", 100));
  await write(hold("SECOND", 150));
  assert.equal((await batch(plan.batch)).available, 250);
  await fail({ action: "ship", order: "FIRST" }, "stage");
  await pay("FIRST");
  const confirm = { action: "confirm", order: "FIRST" },
    payId = randomUUID();
  const paid = await write(confirm, "lin", payId);
  assert.deepEqual(await write(confirm, "lin", payId), paid);
  assert.equal((await batch(plan.batch)).available, 250);
  await write({ action: "ship", order: "FIRST" });
  await fail({ action: "restock", order: "FIRST", note: "skip" }, "stage");
  await write({ action: "return", order: "FIRST", note: "Returned to hub" });
  assert.equal((await batch(plan.batch)).available, 250);
  await write({ action: "restock", order: "FIRST", note: "Rechecked" });
  assert.equal((await batch(plan.batch)).available, 350);
  console.log("PASS last-unit race, 500 minus 100 and 150, expiry, late payment, dispatch and return QC");
  for (const [ref, buyer, state] of [
    ["QLD-1", "A1", "QLD"],
    ["QLD-2", "B2", "NT"],
    ["QLD-3", "C3", "QLD"],
  ]) {
    await admin.query(
      "insert into warehouse.rights(ref,buyer,state,cycle,spec,valid_until) values($1,$2,$3,'FIRST',$4,now()+interval '1 day')",
      [ref, buyer, state, spec],
    );
  }
  const claim = { action: "claim", spec, right: "QLD-1", buyer: "A1" };
  await fail({ ...claim, spec: green }, "right");
  await fail({ ...claim, buyer: "X1" }, "right");
  const two = await Promise.all([request(claim), request(claim)]);
  assert.deepEqual(two.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await two.find((r) => r.ok).json()).tag, "BNE-001-S001");
  const fallback = await write({ ...claim, buyer: "B2", right: "QLD-2" });
  assert.equal(fallback.tag, "SYD-001-S001");
  await fail({ ...claim, buyer: "C3", right: "QLD-3" }, "sample");
  await write({ action: "sendSample", tag: fallback.tag });
  await fail({ action: "sendSample", tag: fallback.tag }, "sample");
  assert.equal((await batch("BNE-001")).sealed, 1);
  assert.equal((await batch("BNE-001")).free, 0);
  console.log("PASS one right and one serialised unit, preferred hub, fallback and master protection");
  const p = await signIn("lin");
  p.setDefaultTimeout(10000);
  async function snapshot(name) {
    await checkView(p, "warehouse-" + name);
    // A static, credential-free copy of the synthetic fixture for the page gate.
    const html = await p.evaluate(() => {
      const copy = document.documentElement.cloneNode(true);
      copy.querySelectorAll("script").forEach((s) => s.remove());
      for (const el of copy.querySelectorAll("input")) el.setAttribute("value", el.value);
      return "<!doctype html>" + copy.outerHTML;
    });
    writeFileSync("qa-report/field/warehouse-" + name + ".html", html);
  }
  await button(p, "Warehouse");
  await wait(p, "Opening investment");
  await snapshot("home");
  await p.getByText("Stock by signed specification", { exact: false }).click();
  await wait(p, "351 ready · 0 free samples · 0 sale units in transit");
  await p.getByText("Stock by signed specification", { exact: false }).click();
  await button(p, "Türkçe");
  await wait(p, "Avustralya deposu");
  await snapshot("tr");
  await button(p, "English");
  await button(p, "New batch");
  await p.locator("select[name=spec]").selectOption(spec);
  const fill = async (k, v) => p.locator('[name="' + k + '"]').fill(String(v));
  for (const [k, v] of Object.entries({
    batch: "TEST-99",
    shipment: "LOT-2026",
    origin: "China",
    samples: 2,
    ready: 10,
  }))
    await fill(k, v);
  for (const [k, v] of Object.entries(costs)) await fill("cost-" + k, v / 100);
  await button(p, "Calculate");
  await wait(p, "A$86.00");
  await snapshot("plan");
  await button(p, "Record incoming batch");
  await wait(p, "TEST-99");
  await button(p, "Receive into QC");
  await fill("note", "Checked sample and master");
  await button(p, "Pass QC");
  await wait(p, "QC passed");
  await p.getByText("Reserve ready stock").click();
  await fill("order", "SHOP-99");
  await fill("buyer", "SHOP-01");
  await fill("qty", 6);
  await button(p, "Hold stock");
  await wait(p, "SHOP-99");
  assert.equal((await batch("TEST-99")).available, 4);
  await snapshot("batch");
  await button(p, "Cancel hold");
  await wait(p, "Cancelled");
  assert.equal((await batch("TEST-99")).available, 10);
  console.log("PASS warehouse UI EN/TR, estimate, incoming batch, QC, hold, release and mobile widths");

  // An inspected return can remain unavailable indefinitely. Retiring a
  // specification also stops further allocations on every matching batch.
  await write(hold("DAMAGED", 2, "TEST-99"));
  await pay("DAMAGED");
  for (const action of ["confirm", "ship"]) await write({ action, order: "DAMAGED" });
  for (const action of ["return", "quarantine"]) await write({ action, order: "DAMAGED", note: "Damage" });
  await fail({ action: "restock", order: "DAMAGED", note: "Retry" }, "stage");
  assert.equal((await batch("TEST-99")).available, 8);
  await admin.query("update warehouse.rights set valid_until=now()-interval '1 second' where ref='QLD-3'");
  await fail({ ...claim, buyer: "C3", right: "QLD-3" }, "right");
  await admin.query("update warehouse.specs set status='superseded' where ref=$1", [spec]);
  const retired = await batch("TEST-99");
  assert.deepEqual([retired.eligible, retired.available, retired.free], [false, 0, 0]);
  await fail(hold("RETIRED", 1, "TEST-99"), "stock");
  await fail({ action: "sendSample", tag: "BNE-001-S001" }, "sample");
  console.log("PASS quarantined returns, expired rights and superseded revisions");
}
