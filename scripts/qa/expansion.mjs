import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { planningScenario, planningScreens } from "./planning.mjs";
import { seed, memberPages } from "./expansion-fixtures.mjs";

export async function expansionScenario({ admin, people, call, signIn, button, wait, checkView }) {
  const read = async (actor, params = {}) => {
    const response = await call(actor, "expansion?" + new URLSearchParams(params));
    const result = await response.json();
    assert.equal(response.status, 200, result.error);
    assert.match(response.headers.get("cache-control"), /no-store/);
    return result;
  };
  const send = (actor, input) => call(actor, "expansion", input);
  const item = async (actor = "mei", spec = "L-001") => (await read(actor, { spec })).items[0];
  const good = async (actor, input) => {
    const r = await send(actor, input);
    assert.equal(r.status, 200, await r.text());
  };
  const sql = (text, params) => admin.query(text, params);
  assert.equal((await call("mei", "expansion")).status, 403);
  await memberPages(admin);
  await seed(admin, people);
  const first = await read("mei");
  assert.deepEqual(
    [first.summary.covered, first.summary.suppliers, first.summary.products, first.pages],
    [40, 120, 360, 30],
  );
  assert.ok(
    first.summary.categories.every((c) => c.products === 9 && c.suppliers === 3 && c.qualified === 3),
  );
  const all = new Set();
  for (let page = 1; page <= first.pages; page++)
    for (const i of (await read("mei", { page })).items) all.add(i.spec);
  assert.equal(all.size, 360);
  const last = await read("mei", { category: "Coffee filters" });
  assert.equal(last.summary.matches, 9);
  assert.equal(new Set(last.items.map((i) => i.supplier)).size, 3);
  assert.equal((await read("mei", { search: "MODEL-L-360" })).items[0].spec, "L-360");
  console.log(
    "PASS 40 covered categories, 120 distinct suppliers, 360 signed products read once over 30 pages",
  );
  const one = await item();
  assert.deepEqual(one.statuses, ["direct", "request", "incoming"]);
  assert.equal(one.incoming, 20);
  assert.equal(one.ready, 0);
  assert.equal(one.samples, 0);
  await sql(`insert into warehouse.batches(code,hub,spec,shipment,origin,master,samples,ready,costs,stage,arrived_at)
    values('MORE-L-001','SYD','L-001','TEST','CN',0,1,0,'{}','qc',now());
    insert into warehouse.units(tag,batch,spec,kind)values('NEXT-L-001','MORE-L-001','L-001','sample')`);
  assert.equal((await item()).samples, 0);
  await sql("update warehouse.batches set stage='passed' where code='MORE-L-001'");
  assert.equal((await item()).samples, 1);
  await sql("update warehouse.specs set status='superseded' where ref='L-360'");
  assert.equal((await read("mei")).summary.products, 359);
  await sql("update warehouse.specs set status='signed' where ref='L-360'");
  const second = await item("review", "L-002");
  assert.deepEqual(second.demand, { requests: 30, served: 10, unmet: 20 });
  assert.equal(second.ready, 20);
  assert.equal((await item("mei", "L-002")).demand, undefined);
  assert.ok(!JSON.stringify(second).includes("PRIVATE-"));
  console.log(
    "PASS protected masters, QC restock, transit, superseded selection and 30 requests minus 10 shipped",
  );
  assert.deepEqual(one.research.range, { low: 2100, high: 2400 });
  assert.equal(one.research.prices.length, 2);
  assert.equal(one.research.trends[0].movement, "rising");
  assert.equal(one.alert, false);
  assert.ok(!JSON.stringify(one).includes("EXPIRED-SOURCE"));
  const save = { action: "save", spec: "L-001", version: 0, saved: true, note: "PRIVATE-COLLECTION" };
  await good("mei", save);
  await good("mei", save);
  assert.equal((await send("mei", { ...save, note: "Edited elsewhere" })).status, 409);
  assert.equal((await item()).alert, true);
  const saved = await read("mei", { saved: "1" });
  assert.deepEqual(
    [saved.summary.category_count, saved.summary.suppliers, saved.summary.products],
    [1, 1, 1],
  );
  for (const actor of ["lin", "review", "review2"])
    assert.ok(!JSON.stringify(await item(actor)).includes(save.note));
  assert.equal((await item("review2")).alert, false);
  await sql("update expansion.sources set revoked_at=now() where id in ('shop-b','signal')");
  assert.equal((await item()).alert, false);
  assert.equal((await item()).research.range, null);
  await sql("update expansion.sources set revoked_at=null");
  await good("mei", { ...save, version: 1, saved: false, note: "" });
  assert.equal((await item()).privateNote.note, "");
  assert.equal((await read("mei", { saved: "1" })).items.length, 0);
  console.log("PASS isolated shortlist, stale write rejection, source rights, comparability and revocation");
  assert.equal((await read("lin")).summary.products, 3);
  assert.equal((await item("lin")).research, undefined);
  const propose = {
    action: "propose",
    kind: "description",
    body: "Reviewed copy",
    base: 0,
    spec: "L-001",
    id: randomUUID(),
  };
  const decision = {
    action: "decide",
    proposal: propose.id,
    outcome: "approve",
    reason: "Reviewed against record",
    id: randomUUID(),
  };
  assert.equal((await send("mei", propose)).status, 403);
  assert.equal((await send("lin", { ...propose, spec: "L-004" })).status, 404);
  await good("lin", propose);
  await good("lin", propose);
  assert.equal((await send("lin", decision)).status, 403);
  assert.equal((await send("lin", { ...propose, id: randomUUID() })).status, 409);
  assert.equal((await item()).description, null);
  const race = await Promise.all([decision, { ...decision, id: randomUUID() }].map((c) => send("review", c)));
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await item()).description, propose.body);
  assert.equal((await send("lin", { ...propose, id: randomUUID() })).status, 409);
  const material = { ...propose, id: randomUUID(), kind: "material", body: "Proposed R2" };
  await good("lin", material);
  const approve = { ...decision, id: randomUUID(), proposal: material.id };
  assert.equal((await send("review", approve)).status, 409);
  await good("review", { ...approve, outcome: "refer" });
  const own = { ...propose, id: randomUUID(), spec: "L-002", body: "Second model update" };
  await good("lin", own);
  await sql("update field.staff set role='reviewer' where id=$1", [people.lin]);
  await sql("update expansion.access set role='review',supplier=null where staff=$1", [people.lin]);
  assert.equal((await send("lin", { ...decision, proposal: own.id, id: randomUUID() })).status, 403);
  await sql(
    "update expansion.access set role='supplier',supplier=(select supplier from expansion.listings where spec='L-001') where staff=$1",
    [people.lin],
  );
  await sql("update field.staff set role='operator' where id=$1", [people.lin]);
  await good("review", {
    ...decision,
    id: randomUUID(),
    proposal: own.id,
    outcome: "return",
    reason: "Review the updated text",
  });
  assert.equal((await item("mei", "L-002")).description, null);
  assert.equal((await item()).revision, "R1");
  assert.ok(!JSON.stringify(await item()).includes(material.body));
  assert.equal((await call("mei", "expansion?tab=changes")).status, 403);
  console.log(
    "PASS supplier scope, concurrent decisions, stale proposals, material change held outside signed terms",
  );
  await planningScenario({ read, send, good, call, sql, people });
  async function capture(p, name) {
    await p.locator(".expansion > fieldset:not([disabled])").waitFor();
    await checkView(p, "expansion-" + name);
    const html = await p.evaluate(() => {
      const doc = document.documentElement.cloneNode(true);
      doc.querySelectorAll("script,link[rel=modulepreload]").forEach((el) => el.remove());
      for (const el of doc.querySelectorAll("link[rel=stylesheet]"))
        el.setAttribute("href", new URL(el.href, location.href).pathname);
      document.querySelectorAll("select").forEach((el, i) => {
        const index = el.selectedIndex;
        if (index >= 0) doc.querySelectorAll("select")[i].options[index].setAttribute("selected", "");
      });
      return "<!doctype html>" + doc.outerHTML;
    });
    writeFileSync("qa-report/field/expansion-" + name + ".html", html);
  }
  async function open(actor) {
    const p = await signIn(actor);
    p.setDefaultTimeout(12000);
    await button(p, "Launch catalogue");
    await p.locator(".ex-item").first().waitFor();
    return p;
  }
  const pick = (p, ref) => p.locator(".ex-item").filter({ hasText: ref }).first().click();
  const buyer = await open("mei");
  await wait(buyer, "Page 1 / 30");
  await capture(buyer, "home");
  await button(buyer, "Next");
  await wait(buyer, "Page 2 / 30");
  await buyer.locator("select[name=category]").selectOption("Coffee filters");
  await button(buyer, "Filter");
  await wait(buyer, "Matching products · 9");
  await wait(buyer, "L-360");
  await capture(buyer, "last");
  await button(buyer, "Clear filters");
  await pick(buyer, "L-001");
  await wait(buyer, "A$21.00 – A$24.00");
  await buyer.locator("textarea[name=note]").fill("Compare delivery options");
  await button(buyer, "Save to shortlist");
  await wait(buyer, "Search interest rose");
  await capture(buyer, "research");
  await button(buyer, "Türkçe");
  await wait(buyer, "Avustralya fiyat karşılaştırması");
  await capture(buyer, "turkish");
  await button(buyer, "English");
  await button(buyer, "← Back to list");
  await button(buyer, "My shortlist");
  await wait(buyer, "Matching products · 1");
  await wait(buyer, "Search interest rising");
  await capture(buyer, "shortlist");
  const supplier = await open("lin");
  await pick(supplier, "L-001");
  await wait(supplier, "Propose an update");
  await capture(supplier, "propose");
  await supplier.locator("select[name=kind]").selectOption("profile");
  await supplier.locator("textarea[name=body]").fill("Revised showroom description");
  await button(supplier, "Send for review");
  await wait(supplier, "Awaiting review");
  assert.equal((await item()).profile, null);
  const reviewer = await open("review");
  await pick(reviewer, "L-002");
  await wait(reviewer, "Stock requests");
  await capture(reviewer, "demand");
  await button(reviewer, "← Back to list");
  await button(reviewer, "Supplier updates");
  await wait(reviewer, "Revised showroom description");
  await capture(reviewer, "review");
  await reviewer.locator("input[name=reason]").fill("Verified copy");
  await button(reviewer, "Approve text");
  await wait(reviewer, "Verified copy");
  await pick(buyer, "L-001");
  await wait(buyer, "Revised showroom description");
  assert.equal((await item("mei", "L-003")).profile, "Revised showroom description");
  assert.equal((await item("mei", "L-004")).profile, null);
  console.log(
    "PASS English and Turkish catalogue, category search, private alerts, supplier profile and independent review screens",
  );
  await planningScreens({ buyer, reviewer, open, pick, button, wait, capture, read });
}
