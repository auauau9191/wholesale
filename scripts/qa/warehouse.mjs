import { normaliseBarcode, spacedBarcode } from "../../warehouse/barcodes.js";
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

export async function warehouseScenario({ admin, people, call, signIn, button, wait, checkView, pilotTest }) {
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
  const arrive = async (ref) =>
    write({ batch: ref, action: "arrive", expected: (await batch(ref)).incoming });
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
  const lookup = (payload, actor = "lin") => call(actor, "warehouse/labels", payload);
  async function labels(input, actor) {
    const response = await lookup(input, actor);
    assert.equal(response.status, 200);
    return (await response.json()).labels;
  }
  const sheet = await labels({ batch: plan.batch }, "mei");
  assert.deepEqual(
    sheet.map((l) => l.kind),
    ["batch", "master", "sample"],
  );
  assert.equal(new Set(sheet.map((l) => l.barcode)).size, 3);
  for (const l of sheet) {
    assert.equal(normaliseBarcode(l.barcode), l.barcode);
    assert.deepEqual(await labels({ barcode: spacedBarcode(l.barcode) }), [l]);
    for (const column of ["right_ref", "costs", "buyer", "document_ref"]) assert.equal(column in l, false);
  }
  const syd = await labels({ batch: "SYD-001" });
  assert.equal((await lookup({ barcode: syd[0].barcode }, "mei")).status, 404);
  assert.equal((await lookup({ barcode: sheet[0].barcode }, "review")).status, 403);
  assert.equal((await lookup({ barcode: "9600000000000000" })).status, 400);
  assert.equal((await lookup({ barcode: "https://example.test" })).status, 400);
  const replace = {
    action: "relabel",
    batch: plan.batch,
    barcode: sheet[1].barcode,
    note: "Damaged sticker",
  };
  await fail({ ...replace, note: " " }, "invalid");
  const ids = [randomUUID(), randomUUID()];
  const swaps = await Promise.all(ids.map((id) => request(replace, "lin", id)));
  assert.deepEqual(swaps.map((r) => r.status).sort(), [200, 409]);
  const changed = await swaps.find((r) => r.ok).json();
  assert.deepEqual(await write(replace, "lin", ids[swaps.findIndex((r) => r.ok)]), changed);
  assert.equal((await lookup({ barcode: replace.barcode })).status, 404);
  const [reissued] = await labels({ barcode: changed.barcode });
  assert.equal(reissued.tag, sheet[1].tag);
  assert.equal(reissued.state, "sealed");
  assert.equal((await batch(plan.batch)).sealed, 1);
  assert.equal((await batch(plan.batch)).history.length, 4);
  console.log("PASS label scope, checksum, one concurrent replacement, retired codes and idempotent replay");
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
  await fail({ action: "restock", order: "FIRST", qty: 100, version: 0, note: "skip" }, "stage");
  await write({ action: "return", order: "FIRST", qty: 100, version: 0, note: "Returned to hub" });
  assert.equal((await batch(plan.batch)).available, 250);
  await write({ action: "restock", order: "FIRST", qty: 100, version: 1, note: "Rechecked" });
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
  const sent = syd.find((l) => l.kind === "sample");
  assert.equal((await labels({ barcode: sent.barcode }))[0].state, "sent");
  await fail({ ...replace, batch: sent.batch, barcode: sent.barcode }, "sample");
  assert.equal((await batch("BNE-001")).sealed, 1);
  assert.equal((await batch("BNE-001")).free, 0);
  console.log("PASS one right and one serialised unit, preferred hub, fallback and master protection");
  const p = await signIn("lin");
  p.setDefaultTimeout(10000);
  async function snapshot(name, view = p) {
    await checkView(view, "warehouse-" + name);
    // A static, credential-free copy of the synthetic fixture for the page gate.
    const html = await view.evaluate(() => {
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
  const fill = async (k, v) => p.locator('[name="' + k + '"]:visible').fill(String(v));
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

  const isChromium = p.context().browser().browserType().name() === "chromium";
  await button(p, "Barcode labels");
  await wait(p, "Labels to print");
  await snapshot("labels");
  const current = await labels({ batch: "TEST-99" });
  const sample = current.find((l) => l.kind === "sample");
  const number = sample.barcode;
  const printPdf = async (name) => {
    if (isChromium) await p.pdf({ path: "qa-report/field/" + name + ".pdf", preferCSSPageSize: true });
  };
  await printPdf("labels-a4");
  await p.locator("[name=paper]").selectOption("roll");
  await printPdf("labels-roll");
  await p.locator("[name=print-label]").selectOption(number);
  assert.equal(await p.locator(".stock-print .stock-sticker").count(), 1);
  const frame = await p.locator(".sticker-preview svg").evaluate(async (svg) => {
    const image = new Image();
    const copy = svg.cloneNode(true);
    copy.setAttribute("width", "882");
    copy.setAttribute("height", "216");
    image.src =
      "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(copy));
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = 960;
    canvas.height = 320;
    const context = canvas.getContext("2d");
    context.fillStyle = "white";
    context.fillRect(0, 0, 960, 320);
    context.drawImage(image, 39, 52);
    return canvas.toDataURL();
  });
  await button(p, "← Back to batch");
  await button(p, "← All batches");
  await button(p, "Scan label");
  await snapshot("scan");
  const input = p.locator("[name=barcode]");
  await input.fill("9600000000000000");
  await input.press("Enter");
  await wait(p, "Check the 16 digits");
  await input.fill(replace.barcode);
  await input.press("Enter");
  await wait(p, "Label unavailable");
  await input.fill(reissued.barcode);
  await input.press("Enter");
  await p.locator(".scan-result").getByText("Sealed master", { exact: false }).waitFor();
  await snapshot("master");
  await p.locator("input[name=barcode-photo]").setInputFiles({
    name: "sample.png",
    mimeType: "image/png",
    buffer: Buffer.from(frame.split(",")[1], "base64"),
  });
  await p.locator(".scan-result h2").getByText(sample.tag).waitFor();
  await p.evaluate(() => {
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: () => Promise.reject(new Error("denied")) },
    });
  });
  await button(p, "Start camera");
  await wait(p, "Camera unavailable");
  assert.equal(await p.locator(".scan-result").count(), 0);
  if (isChromium) {
    await p.evaluate(async (url) => {
      const image = new Image();
      image.src = url;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = 960;
      canvas.height = 320;
      const ctx = canvas.getContext("2d");
      const stream = canvas.captureStream(12);
      const timer = setInterval(() => ctx.drawImage(image, 0, 0), 80);
      window.fixtureTrack = stream.getVideoTracks()[0];
      navigator.mediaDevices.getUserMedia = async () => stream;
      window.clearFrames = () => clearInterval(timer);
    }, frame);
    await button(p, "Start camera");
    await p.locator(".scan-result h2").getByText(sample.tag).waitFor();
    assert.equal(
      await p.evaluate(() => {
        window.clearFrames();
        return window.fixtureTrack.readyState;
      }),
      "ended",
    );
    console.log("PASS image from printed SVG decoded through a simulated live camera, video track stopped");
  } else {
    await input.fill(number);
    await input.press("Enter");
    await wait(p, "Open batch");
  }
  await button(p, "View label");
  await p.getByText("Replace a lost or damaged label").click();
  await fill("label-note", "Torn during handling");
  await button(p, "Retire and replace barcode");
  await p.waitForFunction((old) => document.querySelector("[name=print-label]")?.value !== old, number);
  await wait(p, "Labels to print");
  const after = (await labels({ batch: "TEST-99" })).find((l) => l.tag === sample.tag);
  assert.notEqual(after.barcode, number);
  assert.equal(await p.locator("[name=print-label]").inputValue(), after.barcode);
  assert.equal((await lookup({ barcode: number })).status, 404);
  assert.equal((await batch("TEST-99")).available, 10);
  if (isChromium) {
    await write({ ...plan, batch: "MANY", master: 0, samples: 18, ready: 0 });
    await arrive("MANY");
    await write(qc("MANY"));
    await button(p, "← Back to batch");
    await button(p, "← All batches");
    await button(p, "Refresh");
    await p.locator(".entry").filter({ hasText: "MANY" }).first().click();
    await button(p, "Barcode labels");
    await wait(p, "Labels to print");
    assert.equal(await p.locator(".stock-sheet").count(), 2);
    await printPdf("labels-19");
  }
  console.log("PASS A4 and roll preview, scanner entry, photo decode, denied camera and tracked replacement");
  // One purchase, partial receipt, damage, transfer and onward allocation.
  const move = (action, batch, child, qty, hub = "BNE") => ({
    action,
    batch,
    child,
    qty,
    hub,
    spec,
    note: "Fixture movement",
  });
  await write({ ...plan, batch: "LOT-20", master: 0, samples: 0, ready: 20 });
  const opening = (await board()).portfolio;
  await fail(move("partial", "LOT-20", "PART-00", 20), "stock");
  await fail(move("partial", "LOT-20", "PART-00", 6, "SYD"), "warehouse");
  const early = move("partial", "LOT-20", "PART-06", 6);
  const partId = randomUUID();
  await write(early, "mei", partId);
  await write(early, "mei", partId);
  assert.equal((await batch("LOT-20")).incoming, 14);
  assert.equal((await batch("PART-06")).stage, "qc");
  assert.equal((await batch("PART-06")).available, 0);
  await write(qc("PART-06"));
  assert.equal((await batch("PART-06")).available, 6);
  await fail({ action: "arrive", batch: "LOT-20", expected: 20 }, "stage");
  await arrive("LOT-20");
  await write(qc("LOT-20"));
  assert.equal((await batch("LOT-20")).available, 14);
  await fail(move("partial", "LOT-20", "BAD-PART", 1), "stock");
  await fail(move("transfer", "LOT-20", "PART-06", 3, "SYD"), "duplicate");
  assert.equal((await batch("LOT-20")).available, 14);
  await write(hold("LOCAL", 4, "LOT-20"));
  await fail(move("transfer", "LOT-20", "TO-SYD", 11, "SYD"), "stock");
  await fail(move("transfer", "LOT-20", "TO-SYD", 4), "warehouse");
  const toSydney = move("transfer", "LOT-20", "TO-SYD", 7, "SYD");
  await write(toSydney, "mei");
  assert.equal((await batch("LOT-20")).available, 3);
  assert.equal((await batch("TO-SYD")).available, 0);
  assert.equal((await batch("TO-SYD")).incoming, 7);
  await fail({ action: "arrive", batch: "TO-SYD", expected: 7 }, "batch", "mei");
  await fail({ action: "cost", batch: "TO-SYD", costs }, "cost");
  await arrive("TO-SYD");
  await fail(hold("AT-DEST", 1, "TO-SYD"), "stock");
  await write(qc("TO-SYD"));
  await write(hold("AT-DEST", 1, "TO-SYD"));
  assert.equal((await batch("TO-SYD")).orders[0].amount, String(costs.wholesale));
  await write(move("damage", "TO-SYD", "DENTED", 2, "SYD"));
  assert.equal((await batch("DENTED")).stage, "qc");
  assert.equal((await batch("TO-SYD")).available, 4);
  await write(qc("DENTED", "block"));
  await fail(hold("UNSAFE", 1, "DENTED"), "stock");
  const competing = await Promise.all([
    request(hold("LAST-LOCAL", 3, "LOT-20")),
    request(move("transfer", "LOT-20", "FINAL-03", 3, "SYD")),
  ]);
  assert.deepEqual(competing.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await batch("LOT-20")).available, 0);
  const checkBoard = await board();
  const related = checkBoard.batches.filter((b) => b.purchase_batch === "LOT-20" || b.code === "LOT-20");
  assert.equal(
    related.reduce(
      (n, b) => n + b.available + b.held + b.incoming + (b.stage === "blocked" ? b.ready : 0),
      0,
    ),
    20,
  );
  assert.deepEqual(checkBoard.portfolio, opening);
  assert.equal((await labels({ batch: "TO-SYD" })).length, 1);
  console.log(
    "PASS 20 units conserved across partial QC, damage, hub transfer, checkout race and opening cost",
  );
  // Rehearse a separate split and transfer through the mobile controls.
  await write({ ...plan, batch: "UI-20", master: 0, samples: 0, ready: 20 });
  const ops = await signIn("lin");
  ops.setDefaultTimeout(10000);
  await button(ops, "Warehouse");
  await ops.locator(".entry").filter({ hasText: "UI-20" }).first().click();
  const moveForm = async (text, child, qty) => {
    const details = ops.locator("details").filter({ hasText: text }).first();
    await details.locator("summary").click();
    await details.locator("[name=child]").fill(child);
    await details.locator("[name=qty]").fill(String(qty));
    await details.locator("[name=note]").fill("Fixture " + child);
    if (child === "UI-SYD") await snapshot("transfer", ops);
    await details.getByRole("button").click();
    await ops.getByRole("heading", { name: child, exact: true }).waitFor();
  };
  async function approve() {
    await ops.locator("input[name=note]:visible").fill("Checked master");
    await button(ops, "Pass QC");
    await wait(ops, "QC passed");
  }
  await moveForm("Partial receipt", "UI-06", 6);
  await approve();
  await moveForm("Hub transfer", "UI-SYD", 4);
  await button(ops, "Receive into QC");
  await approve();
  await moveForm("Damage quarantine", "UI-DAMAGE", 1);
  await snapshot("damage", ops);
  await ops.locator("input[name=note]:visible").fill("Dented on receipt");
  await button(ops, "Block batch");
  await wait(ops, "Blocked");
  assert.equal((await batch("UI-20")).incoming, 14);
  assert.equal((await batch("UI-06")).available, 2);
  assert.equal((await batch("UI-SYD")).available, 3);
  assert.equal((await batch("UI-DAMAGE")).available, 0);
  console.log("PASS partial delivery, transfer to Sydney, independent receipt and damaged stock UI");
  // An inspected return can remain unavailable indefinitely. Retiring a
  // specification also stops further allocations on every matching batch.
  await write(hold("DAMAGED", 2, "TEST-99"));
  await pay("DAMAGED");
  for (const action of ["confirm", "ship"]) await write({ action, order: "DAMAGED" });
  for (const action of ["return", "quarantine"])
    await write({ action, order: "DAMAGED", qty: 2, version: action === "return" ? 0 : 1, note: "Damage" });
  await fail({ action: "restock", order: "DAMAGED", qty: 2, version: 2, note: "Retry" }, "stage");
  assert.equal((await batch("TEST-99")).available, 8);
  await write(hold("MIXED", 5, "TEST-99"));
  await pay("MIXED");
  for (const action of ["confirm", "ship"]) await write({ action, order: "MIXED" });
  const inspect = (action, qty, version) => ({
    action,
    qty,
    version,
    order: "MIXED",
    note: "Test inspection",
  });
  await fail(inspect("return", 6, 0), "stock");
  await button(ops, "← All batches");
  await button(ops, "Refresh");
  await ops.locator(".entry").filter({ hasText: "TEST-99" }).first().click();
  const returnForm = ops
    .locator("section > div.block")
    .filter({ hasText: "MIXED" })
    .filter({ has: ops.locator("input[type=number]") });
  await returnForm.locator("input[type=number]").fill("3");
  await returnForm.locator("input:not([type])").fill("Partial return");
  await returnForm.getByRole("button", { name: "Receive return", exact: true }).click();
  await returnForm.getByText("Units inspected", { exact: false }).waitFor();
  await snapshot("return", ops);
  await fail(inspect("restock", 4, 1), "stock");
  const inspectId = randomUUID();
  await write(inspect("restock", 2, 1), "lin", inspectId);
  await write(inspect("restock", 2, 1), "lin", inspectId);
  await fail(inspect("quarantine", 1, 1), "stage");
  assert.equal((await batch("TEST-99")).available, 5);
  await write(inspect("quarantine", 1, 2));
  await fail(inspect("return", 3, 3), "stock");
  await write(inspect("return", 2, 3));
  await write(inspect("restock", 2, 4));
  const mixed = await batch("TEST-99");
  const mixedOrder = mixed.orders.find((o) => o.ref === "MIXED");
  assert.deepEqual(
    [mixed.available, mixed.committed, mixedOrder.restocked_qty, mixedOrder.quarantined_qty],
    [7, 3, 4, 1],
  );
  await fail(inspect("return", 1, 5), "stage");
  console.log("PASS partial returns, mixed QC outcomes, stale decisions and duplicate credits");
  await admin.query("update warehouse.rights set valid_until=now()-interval '1 second' where ref='QLD-3'");
  await fail({ ...claim, buyer: "C3", right: "QLD-3" }, "right");
  await admin.query("insert into warehouse.access(staff,hub) values ($1,'ALL')", [people.review]);
  const masterPlan = { ...plan, batch: "REF-NEW", samples: 0, ready: 0, master: 1 };
  await write(masterPlan);
  await arrive(masterPlan.batch);
  await fail(qc(masterPlan.batch), "master");
  const changeMaster = {
    action: "replaceMaster",
    batch: masterPlan.batch,
    barcode: reissued.barcode,
    note: "Damage, QC report 2",
  };
  await fail(changeMaster, "reviewer", "lin");
  await fail({ ...changeMaster, barcode: sheet[2].barcode }, "barcode", "review");
  await write({ ...masterPlan, batch: "REF-OWN" }, "review");
  await arrive("REF-OWN");
  await fail({ ...changeMaster, batch: "REF-OWN" }, "reviewer", "review");
  await write({ ...masterPlan, batch: "REF-SYD", hub: "SYD" });
  await arrive("REF-SYD");
  await fail({ ...changeMaster, batch: "REF-SYD" }, "barcode", "review");
  const reviewerPage = await signIn("review");
  await button(reviewerPage, "Warehouse");
  await reviewerPage.locator(".entry").filter({ hasText: "REF-NEW" }).first().click();
  const change = reviewerPage.locator("details").filter({ hasText: "Replace sealed master" });
  await change.locator("summary").click();
  await change.locator("[name=barcode]").fill(changeMaster.barcode);
  await change.locator("[name=note]").fill(changeMaster.note);
  await snapshot("replace", reviewerPage);
  await change.getByRole("button").click();
  await wait(reviewerPage, "QC passed");
  const original = await batch(plan.batch),
    successor = await batch(masterPlan.batch);
  assert.equal(original.sealed, 0);
  assert.equal(successor.sealed, 1);
  assert.equal(original.units.find((u) => u.kind === "master").replaced_by, "REF-NEW-M");
  assert.equal(original.history[0].action, "replaceMaster");
  assert.equal((await lookup({ barcode: reissued.barcode })).status, 404);
  assert.equal((await labels({ batch: masterPlan.batch }))[1].state, "sealed");
  await fail({ action: "sendSample", tag: "REF-NEW-M" }, "sample");
  await fail({ action: "sendSample", tag: reissued.tag }, "sample");
  console.log(
    "PASS independent master replacement, retained history, retired barcode and dispatch exclusion",
  );
  if (pilotTest)
    await pilotTest({
      admin,
      people,
      call,
      signIn,
      button,
      wait,
      checkView,
      write,
      batch,
      pay,
      spec,
      sample: fallback.tag,
      plan,
      arrive,
      qc,
    });
  await admin.query("update warehouse.specs set status='superseded' where ref=$1", [spec]);
  const retired = await batch("TEST-99");
  assert.deepEqual([retired.eligible, retired.available, retired.free], [false, 0, 0]);
  await fail(hold("RETIRED", 1, "TEST-99"), "stock");
  await fail({ action: "sendSample", tag: "BNE-001-S001" }, "sample");
  console.log("PASS quarantined returns, expired rights and superseded revisions");
}
