import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import pg from "pg";
import { restoreCatalogue } from "./catalogue-restore.mjs";
import { exerciseDesk } from "./publication.mjs";
import { seed } from "./expansion-fixtures.mjs";
import { readerAddress } from "../../src/lib/handoffPreview.server.js";
import { propose, inspect, decide } from "../../handoff/review.js";

const roles = [
  "lotwise_handoff_reader",
  "lotwise_handoff_review",
  "lotwise_expansion_access",
  "lotwise_warehouse_access",
  "lotwise_field_worker",
  "lotwise_field_access",
];

async function setup(source, people) {
  await source.query("begin");
  try {
    for (const root of ["field/supabase/migrations", "warehouse/migrations", "expansion/migrations"]) {
      for (const path of readdirSync(root).sort()) {
        if (!path.endsWith(".sql") || path.endsWith("_provision_staging_worker_login.sql")) continue;
        await source.query(readFileSync(root + "/" + path, "utf8"));
      }
    }
    await source.query(readFileSync("handoff/rehearsal.sql", "utf8"));
    for (const [name, id] of Object.entries(people)) {
      await source.query("insert into field.staff(id,code,role) values ($1,$2,$3)", [
        id,
        name.toUpperCase(),
        name.startsWith("review") ? "reviewer" : "operator",
      ]);
    }
    await source.query("alter role lotwise_handoff_reader login; alter role lotwise_handoff_review login");
    await source.query("commit");
  } catch (error) {
    await source.query("rollback");
    throw error;
  }
}

export async function prepareHandoff(admin, memberUrl, actors) {
  const reader = readerAddress(memberUrl);
  const name = new URL(reader).pathname.slice(1);
  const url = memberUrl.replace(/member_qa_.*$/, name);
  const db = new pg.Client(url);
  const writer = new pg.Client(url);
  const member = new pg.Client(memberUrl);
  const people = {
    lin: randomUUID(),
    mei: randomUUID(),
    review: randomUUID(),
    review2: randomUUID(),
    review3: randomUUID(),
  };
  let created = false,
    installed = false;
  async function close() {
    await writer.end();
    await member.end();
    await db.end();
    if (created) await admin.query("drop database " + name + " with (force)");
    if (installed) await admin.query("drop role " + roles.join(","));
  }
  try {
    assert.equal(
      (await admin.query("select 1 from pg_roles where rolname=any($1::text[])", [roles])).rowCount,
      0,
      "Use the disposable release cluster",
    );
    await admin.query("create database " + name);
    created = true;
    await db.connect();
    await member.connect();
    for (const key of ["review", "review2", "lin"]) {
      const email = key + "@example.test";
      actors.set("Bearer " + key, { id: "auth-" + key, email });
      await member.query("insert into public.users(id,auth_id,email,role) values($1,$2,$3,'admin')", [
        people[key],
        "auth-" + key,
        email,
      ]);
    }
    await setup(db, people);
    installed = true;
    await seed(db, people);
    await writer.connect();
    await writer.query("set role lotwise_handoff_review");
    await assert.rejects(writer.query("delete from handoff.events"), { code: "42501" });
    await assert.rejects(writer.query("update handoff.proposals set base=1"), { code: "42501" });
    await assert.rejects(writer.query("select * from field.files"), { code: "42501" });
    await assert.rejects(writer.query("update warehouse.specs set status='draft'"), { code: "42501" });
    await db.query(`update expansion.access set role='review' where staff=$1`, [people.review2]);
    await db.query("insert into expansion.access values ($1,'review',null)", [people.review3]);
    await db.query("insert into handoff.publishers select staff from expansion.access where role='review'");
    const restricted = new pg.Client(reader);
    try {
      await restricted.connect();
      assert.equal((await restricted.query("select * from handoff.member_catalogue")).rowCount, 0);
      for (const table of [
        "handoff.proposals",
        "handoff.events",
        "field.visits",
        "warehouse.specs",
        "expansion.shortlist",
      ]) {
        await assert.rejects(restricted.query("select * from " + table + " limit 1"), { code: "42501" });
      }
      await assert.rejects(restricted.query("delete from handoff.events"), { code: "42501" });
    } finally {
      await restricted.end();
    }
    return { db, writer, people, member, url, close };
  } catch (error) {
    await close();
    throw error;
  }
}

const selections = Array.from({ length: 360 }, (_, i) => ({
  spec: "L-" + String(i + 1).padStart(3, "0"),
  colour: "Blue",
}));
const request = (proposal, action = "approve") => ({
  request: randomUUID(),
  proposal,
  action,
  reason: "Synthetic review",
});
const packet = (base = 0, items = selections) => ({ id: randomUUID(), base, selections: items });

async function review({ db: source, writer: db, people, url }) {
  const { lin, review, review2, review3 } = people;
  const first = packet(0, selections.slice(0, 1));
  const send = (actor, command) => decide(db, actor, command);
  await assert.rejects(propose(db, lin, first), /access/);
  // Internal warehouse references are insufficient for a member signature.
  await assert.rejects(propose(db, review, first), /ineligible/);
  await source.query(
    "update warehouse.specs set document_ref='https://evidence.example.test/PRIVATE-'||ref||'.pdf'",
  );
  await assert.rejects(propose(db, review, packet(0, [selections[0], selections[0]])), /duplicate/);
  await assert.rejects(propose(db, review, packet(0, [{ spec: "L-001", colour: "Black" }])), /colour/);
  await propose(db, review, first);
  await assert.rejects(send(review, request(first.id)), /not-independent/);
  await assert.rejects(send(lin, request(first.id)), /access/);
  const returned = request(first.id, "return");
  const seq = await send(review2, returned);
  assert.equal(await send(review2, returned), seq);
  await assert.rejects(send(review2, { ...returned, reason: "Different action" }), /conflict/);
  await assert.rejects(send(review2, request(first.id)), /decided/);
  const other = packet(0, selections.slice(0, 1));
  await propose(db, review2, other);
  // The person who accepted the original visit cannot independently publish it.
  await assert.rejects(send(review, request(other.id)), /not-independent/);
  await source.query(
    "update warehouse.specs set document_ref='https://example.test/PRIVATE-new' where ref='L-001'",
  );
  await assert.rejects(send(review3, request(other.id)), /changed/);
  await send(review3, request(other.id, "return"));
  assert.equal((await db.query("select * from handoff.member_catalogue")).rowCount, 0);
  console.log(
    "PASS private reader, independent approval, blocked internal references and changed document evidence",
  );

  const all = packet();
  const counts = await propose(db, review, all);
  assert.deepEqual([counts.products, counts.suppliers, counts.categories], [360, 120, 40]);
  assert.deepEqual(await propose(db, review, all), counts);
  await assert.rejects(propose(db, review, { ...all, selections: selections.slice(1) }), /conflict/);
  const detail = await inspect(db, review3, all.id);
  assert.equal(detail.items.length, 360);
  assert.equal(detail.adds.length, 360);
  assert.deepEqual(detail.changes, []);
  assert.doesNotMatch(JSON.stringify(detail), /PRIVATE|proof|document_ref/);
  assert.equal((await db.query("select * from handoff.member_catalogue")).rowCount, 0);
  const commands = [request(all.id), request(all.id)];
  const second = new pg.Client(url);
  await second.connect();
  try {
    await second.query("set role lotwise_handoff_review");
    const results = await Promise.allSettled([
      send(review2, commands[0]),
      decide(second, review3, commands[1]),
    ]);
    const won = results.findIndex((r) => r.status === "fulfilled");
    assert.notEqual(won, -1, String(results[0].reason));
    assert.equal(results[1 - won].reason.message, "decided");
    const generation = results[won].value;
    const actor = won === 0 ? review2 : review3;
    assert.equal(await send(actor, commands[won]), generation);
    const replacement = packet(generation, selections.slice(1));
    await propose(db, review, replacement);
    assert.deepEqual((await inspect(db, actor, replacement.id)).removes, ["P-1"]);
    console.log("PASS concurrent approvals, idempotent retry, exact selection and proposed removals");
    return { all, actor, replacement };
  } finally {
    await second.end();
  }
}

export async function exerciseHandoff(page, origin, capture, release) {
  const { db, writer, member, people } = release;
  const api = origin + "/api/member-preview";
  const load = async (status = 200, extra = "") => {
    const res = await fetch(api + extra, { headers: { authorization: "Bearer local-test" } });
    assert.equal(res.status, status);
    assert.match(res.headers.get("cache-control"), /private, no-store/);
    const value = await res.json();
    if (status !== 200) assert.equal(value, null);
    return value;
  };
  assert.equal((await fetch(api)).status, 401);
  await load(403);
  await member.query("update public.member_profile set is_demo=true where user_email='buyer@example.test'");
  await member.query(
    "insert into public.hub(hub_code,is_active,is_demo) values ('BNE',true,true),('SYD',false,true)",
  );
  assert.deepEqual((await load()).products, []);
  const { all, actor, replacement } = await review(release);
  const approved = await restoreCatalogue(release, 360);
  const before = await load(200, "?supplier=bogus&viewer=other");
  assert.equal(before.demo, true);
  assert.deepEqual(
    [before.products.length, before.suppliers.length, new Set(before.products.map((p) => p.code)).size],
    [360, 120, 40],
  );
  assert.equal(
    before.products.reduce((n, p) => n + p.samples, 0),
    359,
  );
  assert.deepEqual(before.requests, []);
  assert.deepEqual((await load(200, "?section=orders")).orders, []);
  assert.doesNotMatch(
    JSON.stringify(before),
    /PRIVATE|TEST-|FREE-|MASTER-|document_ref|example\.test|owner|proof|wholesale|DEMO-REQUEST/,
  );
  const first = async () => (await load()).products.find((p) => p.id === "P-1");
  assert.equal((await first()).samples, 0);
  await db.query(`insert into warehouse.batches(code,hub,spec,shipment,origin,master,samples,ready,costs,stage,arrived_at)
    values('SYD-TEST','SYD','L-001','TEST','CN',0,1,0,'{}','qc',now());
    insert into warehouse.units(tag,batch,spec,kind) values('FREE-TEST','SYD-TEST','L-001','sample')`);
  await member.query("update public.hub set is_active=true where hub_code='SYD' and is_demo");
  assert.equal((await first()).samples, 0);
  await db.query("update warehouse.batches set stage='passed' where code='SYD-TEST'");
  assert.deepEqual((await first()).availability, [{ hub: "SYD", colour: "Blue", count: 1 }]);
  await member.query("update public.hub set is_active=false where hub_code='SYD' and is_demo");
  assert.equal((await first()).samples, 0);
  await db.query("update warehouse.specs set status='superseded' where ref='L-360'");
  assert.equal((await load()).products.length, 359);
  await db.query("update warehouse.specs set status='signed' where ref='L-360'");
  await db.query("update field.staff set active=false where id=$1", [actor]);
  assert.deepEqual((await load()).products, []);
  await db.query("update field.staff set active=true where id=$1", [actor]);
  console.log(
    "PASS built demo-only preview, 40 categories, 120 suppliers, 360 reviewed products, live QC and hub changes",
  );

  await page.goto(origin + "/member-preview");
  await page.getByText("Demo · Read-only preview", { exact: true }).waitFor();
  await page.getByText("360 products / 120 suppliers").waitFor();
  await capture("handoff");
  await page.getByRole("searchbox").fill("L-360");
  await page.getByRole("link", { name: "Coffee filters · L-360" }).click();
  await page.getByText("Brisbane · Blue", { exact: true }).waitFor();
  await capture("handoff-product");
  await db.query("update warehouse.specs set status='superseded' where ref='L-360'");
  await assert.rejects(decide(writer, actor, request(replacement.id)), /ineligible/);
  // A freshly reviewed replacement must supersede the whole set atomically.
  // Hold a second proposal at the same generation to check that no stale
  // approval or withdrawal can change the resulting catalogue.
  await db.query("update warehouse.specs set status='signed' where ref='L-360'");
  const waiting = packet(replacement.base, selections.slice(0, 1));
  await propose(writer, people.review, waiting);
  await db.query(
    "update warehouse.specs set document_ref='https://example.test/PRIVATE-other' where ref='L-001'",
  );
  assert.equal(await first(), undefined);
  const updated = packet(replacement.base, selections.slice(0, 2));
  await propose(writer, people.review, updated);
  const delta = await inspect(writer, actor, updated.id);
  assert.deepEqual(delta.changes, ["P-1"]);
  assert.equal(delta.removes.length, 358);
  await decide(writer, actor, request(replacement.id));
  assert.equal((await load()).products.length, 359);
  await assert.rejects(decide(writer, actor, request(all.id, "withdraw")), /stale/);
  await assert.rejects(decide(writer, actor, request(waiting.id)), /stale/);
  const stop = request(replacement.id, "withdraw");
  const generation = await decide(writer, actor, stop);
  assert.equal(await decide(writer, actor, stop), generation);
  await assert.rejects(decide(writer, actor, request(updated.id)), /stale/);
  assert.deepEqual((await load()).products, []);
  await page.goto(origin + "/member-preview");
  await page.getByText("There are no published products for this account yet.").waitFor();
  await capture("handoff-withdrawn");
  assert.equal((await member.query("select count(*)::int n from public.product")).rows[0].n, 361);
  assert.equal(
    (await db.query("select count(*)::int n from handoff.events where action='approve'")).rows[0].n,
    2,
  );
  await assert.rejects(inspect(writer, people.mei, all.id), /access/);
  const withdrawn = await restoreCatalogue(release, 0);
  await exerciseDesk(page, origin, capture, release, load);
  await db.query("revoke select on handoff.member_catalogue from lotwise_handoff_reader");
  await load(503);
  if (process.env.CATALOGUE_DRILL)
    writeFileSync(process.env.CATALOGUE_DRILL, JSON.stringify({ approved, withdrawn }), {
      flag: "wx",
      mode: 0o600,
    });
  console.log("PASS withdrawal, stale replacement and unavailable reader never fall back to legacy listings");
}
