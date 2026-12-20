import { z } from "zod";
import { check, parse, reply } from "../field/media.js";
import { plans, planDocument, recommendation, savePlan } from "./planning.js";
import { portfolio, recordReview } from "./portfolio.js";
import { catalogue, changes } from "./queries.js";

const spec = z.string().regex(/^[A-Z0-9-]{1,48}$/);
const version = z.int().nonnegative().max(2147483646);
const params = z.strictObject({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  category: z.string().max(240).default(""),
  search: z.string().trim().max(120).default(""),
  saved: z
    .enum(["0", "1"])
    .default("0")
    .transform((x) => x === "1"),
  spec: spec.nullable().default(null),
  tab: z.enum(["catalogue", "changes", "plans", "portfolio"]).default("catalogue"),
});
const command = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("plan"), spec, version, document: planDocument.nullable() }),
  z.strictObject({
    action: z.literal("recommend"),
    id: z.uuid(),
    spec,
    version,
    stamp: z.string().regex(/^[0-9a-f]{64}$/),
    proposal: recommendation,
  }),
  z.strictObject({
    action: z.literal("assess"),
    id: z.uuid(),
    spec,
    recommendation: z.uuid(),
    reason: z.string().trim().min(2).max(240),
    outcome: z.enum(["approve", "return"]),
  }),
  z.strictObject({
    action: z.literal("save"),
    spec,
    version,
    saved: z.boolean(),
    note: z.string().trim().max(600),
  }),
  z.strictObject({
    action: z.literal("propose"),
    id: z.uuid(),
    kind: z.enum(["profile", "description", "material"]),
    spec: spec.nullable(),
    base: version,
    body: z.string().trim().min(2).max(600),
  }),
  z.strictObject({
    action: z.literal("decide"),
    id: z.uuid(),
    proposal: z.uuid(),
    outcome: z.enum(["approve", "return", "refer"]),
    reason: z.string().trim().min(2).max(240),
  }),
]);
const one = async (db, sql, args) => (await db.query(sql, args)).rows[0];
const lock = (db, key) =>
  db.query("select pg_advisory_xact_lock(hashtextextended($1,0))", ["expansion:" + key]);

async function save(db, user, c) {
  check(user.role === "buyer", 403, "access");
  check(c.saved || !c.note, 400, "invalid");
  await lock(db, "private:" + user.staff + ":" + c.spec);
  const args = [user.staff, c.spec];
  const before = await one(db, "select * from expansion.shortlist where owner=$1 and spec=$2", args);
  if (before && before.version === c.version + 1 && before.saved === c.saved && before.note === c.note)
    return;
  check((before?.version ?? 0) === c.version, 409, "stale");
  if (c.saved)
    check(await one(db, "select 1 from expansion.catalogue where spec=$1", [c.spec]), 404, "missing");
  else check(before?.saved, 404, "missing");
  await db.query(
    `insert into expansion.shortlist(owner,spec,saved,note) values($1,$2,$3,$4)
   on conflict(owner,spec) do update set saved=excluded.saved,note=excluded.note,version=expansion.shortlist.version+1`,
    [...args, c.saved, c.note],
  );
}

const topic = (db, p) => lock(db, [p.supplier, p.kind, p.spec || ""].join(":"));
async function verifyTarget(db, p) {
  const row = await one(
    db,
    `select coalesce(v.version,0) as version
    from expansion.partners b left join expansion.copy v
      on v.supplier=b.supplier and v.kind=$2 and v.spec is not distinct from $3
    where b.supplier=$1 and b.active and ($3::text is null or exists(
      select 1 from expansion.catalogue c where c.spec=$3 and c.supplier=b.supplier))`,
    [p.supplier, p.kind, p.spec],
  );
  check(row, 404, "missing");
  check(row.version === p.base, 409, "stale");
}

async function propose(db, user, c) {
  check(user.role === "supplier", 403, "access");
  check((c.kind === "profile") === (c.spec === null), 400, "invalid");
  await lock(db, "proposal:" + c.id);
  const args = [c.id, user.staff, user.supplier, c.kind, c.spec, c.body, c.base];
  const prior = await one(
    db,
    `select author=$2 and supplier=$3 and kind=$4 and spec is not distinct from $5
    and body=$6 and base=$7 as same from expansion.proposals where id=$1`,
    args,
  );
  if (prior) return check(prior.same, 409, "stale");
  const target = { ...c, supplier: user.supplier };
  await topic(db, target);
  await verifyTarget(db, target);
  check(
    !(await one(
      db,
      `select 1 from expansion.proposals p where supplier=$1 and kind=$2
    and spec is not distinct from $3 and not exists(select 1 from expansion.decisions where proposal=p.id)`,
      [user.supplier, c.kind, c.spec],
    )),
    409,
    "pending",
  );
  await db.query(
    "insert into expansion.proposals(id,author,supplier,kind,spec,body,base) values($1,$2,$3,$4,$5,$6,$7)",
    args,
  );
}

async function decide(db, user, c) {
  check(user.role === "review", 403, "access");
  const p = await one(db, "select * from expansion.proposals where id=$1", [c.proposal]);
  check(p, 404, "missing");
  check(p.author !== user.staff, 403, "access");
  await topic(db, p);
  const args = [c.id, p.id, user.staff, c.outcome, c.reason];
  const prior = await one(
    db,
    `select id=$1 and reviewer=$3 and outcome=$4 and reason=$5 as same
    from expansion.decisions where proposal=$2`,
    args,
  );
  if (prior) return check(prior.same, 409, "stale");
  if (c.outcome !== "return") {
    check(c.outcome === (p.kind === "material" ? "refer" : "approve"), 409, "verification");
    await verifyTarget(db, p);
  }
  await db.query(
    "insert into expansion.decisions(id,proposal,reviewer,outcome,reason) values($1,$2,$3,$4,$5)",
    args,
  );
}

export async function expansion(db, staff, request) {
  const read = request.method === "GET";
  check(read || request.method === "POST", 404, "route");
  const input = read
    ? params.parse(Object.fromEntries(new URL(request.url).searchParams))
    : command.parse(await parse(request));
  await db.query(read ? "begin isolation level repeatable read read only" : "begin");
  try {
    const user = await one(
      db,
      `select a.* from expansion.access a left join expansion.partners p using(supplier)
      where a.staff=$1 and (a.role<>'supplier' or p.active)`,
      [staff.id],
    );
    check(user && (user.role !== "review" || staff.role === "reviewer"), 403, "access");
    let result = { ok: true };
    if (read) {
      if (input.tab === "plans") result = await plans(db, user, input);
      else if (input.tab === "portfolio") result = await portfolio(db, user, input);
      else if (input.tab === "changes") result = await changes(db, user, input.page);
      else {
        check(!input.saved || user.role === "buyer", 403, "access");
        result = await catalogue(db, user, input);
      }
    } else if (input.action === "plan") await savePlan(db, user, input);
    else if (input.action === "recommend" || input.action === "assess") await recordReview(db, user, input);
    else if (input.action === "save") await save(db, user, input);
    else if (input.action === "propose") await propose(db, user, input);
    else await decide(db, user, input);
    await db.query("commit");
    return reply(result);
  } catch (e) {
    await db.query("rollback");
    if (e.code === "23505") return reply({ error: "stale" }, 409);
    throw e;
  }
}
