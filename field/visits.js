import { register } from "./register.js";
import { z } from "zod";
import { companyFields, productFields, complete, PART, kinds } from "../src/field/model.js";
import { check, descriptor, reply, digest } from "./media.js";

const fields = (labels) =>
  Object.fromEntries(Object.keys(labels).map((k) => [k, z.string().max(2000).optional()]));
const visitBody = z.strictObject({
  date: z.iso.date(),
  supplierId: z.uuid(),
  facilityId: z.uuid(),
  type: z.enum(["factory", "showroom", "warehouse", "other"]),
  partner: z.string().trim().toUpperCase().max(32),
  company: z.strictObject(fields(companyFields)),
  products: z
    .array(
      z.strictObject({
        ...fields(productFields),
        id: z.uuid(),
        unitId: z.uuid(),
        tag: z
          .string()
          .trim()
          .toUpperCase()
          .regex(/^[A-Z0-9-]{2,48}$/),
      }),
    )
    .min(1)
    .max(100),
  files: z
    .array(
      descriptor.extend({
        kind: z.enum(Object.keys(kinds)),
        name: z.string().min(1).max(255),
        product: z.uuid().nullable(),
        revision: z.string().max(2000),
      }),
    )
    .max(200),
  missing: z.string().max(2000),
});
const change = z.strictObject({
  version: z.int().nonnegative(),
  requestId: z.uuid(),
  action: z.enum(["save", "submit", "accept", "return"]),
  body: visitBody.optional(),
  note: z.string().trim().max(2000).default(""),
  rejected: z.uuid().optional(),
  receipts: z.array(digest).max(200).optional(),
  supplierDecision: z
    .string()
    .regex(/^(new|S-[1-9][0-9]*)$/)
    .optional(),
});

async function linkEvidence(db, actor, id, body) {
  const seen = new Set();
  for (const f of body.files) {
    check(
      !seen.has(f.digest) && (!f.product || body.products.some((p) => p.id === f.product)),
      400,
      "invalid",
    );
    seen.add(f.digest);
    const linked = await db.query(
      "update field.files set visit=$1 where id=$2 and bytes=$3 and digest=$4 and cardinality(hashes)=$5 " +
        "and ((visit is null and owner=$6) or visit=$1)",
      [id, f.id, f.bytes, f.digest, Math.ceil(f.bytes / PART), actor],
    );
    check(linked.rowCount, 400, "integrity");
  }
}

async function labels(db, id, products) {
  for (const attr of ["tag", "unitId", "id"]) {
    check(new Set(products.map((p) => p[attr])).size === products.length, 409, "tag");
  }
  for (const p of products) {
    await db.query("insert into field.units(unit,product,visit) values($1,$2,$3) on conflict do nothing", [
      p.unitId,
      p.id,
      id,
    ]);
    check(
      (
        await db.query("select 1 from field.units where unit=$1 and product=$2 and visit=$3", [
          p.unitId,
          p.id,
          id,
        ])
      ).rowCount,
      409,
      "conflict",
    );
    await db.query(
      "insert into field.tags(tag, visit, product, unit) values($1,$2,$3,$4) on conflict do nothing",
      [p.tag, id, p.id, p.unitId],
    );
    const found = await db.query(
      "select 1 from field.tags where tag=$1 and visit=$2 and product=$3 and unit=$4",
      [p.tag, id, p.id, p.unitId],
    );
    check(found.rowCount, 409, "tag");
  }
}

export async function visitRequest(db, staff, id, payload) {
  const c = change.parse(payload);
  const review = c.action === "accept" || c.action === "return";
  check(staff.role === (review ? "reviewer" : "operator"), 403, "denied");
  await db.query("begin");
  try {
    if (!review && c.version === 0) {
      await db.query("insert into field.visits(id,owner) values($1,$2) on conflict do nothing", [
        id,
        staff.id,
      ]);
    }
    const v = (await db.query("select * from field.visits where id=$1 for update", [id])).rows[0];
    const involved = v && [v.owner, v.partner].includes(staff.id);
    check(v && (review ? !involved : involved), 403, "denied");
    const replay = await db.query(
      "select version from field.events where request_id=$1 and visit=$2 and actor=$3",
      [c.requestId, id, staff.id],
    );
    if (replay.rowCount) {
      await db.query("commit");
      return reply(replay.rows[0]);
    }
    check(c.version === v.version, 409, "conflict");
    let body = v.body;
    let partner = v.partner;
    if (review) {
      check(!c.body && v.status === "submitted", 409, "conflict");
      if (c.action === "return") {
        check(c.note && (!c.rejected || body.files.some((f) => f.id === c.rejected)), 400, "invalid");
      } else {
        const blocked = await db.query(
          "select 1 from field.events where visit=$1 and rejected_digest=any($2::text[])",
          [id, body.files.map((f) => f.digest)],
        );
        check(!blocked.rowCount, 400, "replace");
        const downloaded = await db.query(
          "select f.id from field.reads r join field.files f on f.id=r.file" +
            " where r.reviewer=$1 and r.version=$2 and f.visit=$3 and r.next_part=cardinality(f.hashes)",
          [staff.id, v.version, id],
        );
        const read = new Set(downloaded.rows.map((r) => r.id));
        check(
          !c.rejected &&
            body.files.length &&
            !body.missing.trim() &&
            body.files.every((f) => read.has(f.id) && c.receipts?.includes(f.digest)),
          400,
          "integrity",
        );
      }
    } else {
      check(["draft", "returned"].includes(v.status) && c.body && !c.rejected, 409, "conflict");
      body = c.body;
      if (v.version) {
        check(
          body.supplierId === v.body.supplierId && body.facilityId === v.body.facilityId,
          409,
          "conflict",
        );
        for (const p of v.body.products) {
          check(
            body.products.some((n) => n.id === p.id && n.unitId === p.unitId),
            409,
            "conflict",
          );
        }
      }
      if (staff.id === v.owner) {
        partner = body.partner
          ? (
              await db.query("select id from field.staff where code=$1 and role='operator' and active", [
                body.partner,
              ])
            ).rows[0]?.id
          : null;
        check(partner !== undefined && partner !== staff.id, 400, "partner");
      } else check(body.partner === v.body.partner, 403, "denied");
      if (c.action === "submit") {
        check(complete(body), 400, "invalid");
        const blocked = await db.query(
          "select 1 from field.events where visit=$1 and rejected_digest=any($2::text[])",
          [id, body.files.map((f) => f.digest)],
        );
        check(!blocked.rowCount, 400, "replace");
      }
      await labels(db, id, body.products);
      await linkEvidence(db, staff.id, id, body);
    }
    // A previous operator cannot become this visit's independent reviewer.
    // Recheck on the server even for offline requests from an older client.
    if (c.action !== "save") {
      const eligible = await db.query(
        "select 1 from field.staff s where s.active and s.role='reviewer' " +
          "and ($2::uuid is null or s.id=$2) and s.id<>$3 and s.id is distinct from $4 " +
          "and not exists(select 1 from field.events e where e.visit=$1 and e.action in ('save','submit') " +
          "and (e.actor=s.id or e.snapshot->>'partner'=s.code)) limit 1",
        [id, review ? staff.id : null, v.owner, partner],
      );
      check(eligible.rowCount, review ? 403 : 409, review ? "denied" : "reviewer");
    }
    const status = { save: "draft", submit: "submitted", accept: "accepted", return: "returned" }[c.action];
    const version = v.version + 1;
    await db.query(
      "update field.visits set version=$2,status=$3,body=$4,partner=$5,updated_at=now() where id=$1",
      [id, version, status, body, partner],
    );
    const rejected = body.files.find((f) => f.id === c.rejected);
    const note = rejected ? rejected.name + " (" + rejected.id + ") — " + c.note : c.note;
    await db.query(
      "insert into field.events(visit,version,request_id,actor,action,note,snapshot,rejected_digest) values($1,$2,$3,$4,$5,$6,$7,$8)",
      [id, version, c.requestId, staff.id, c.action, note, body, rejected?.digest],
    );
    if (c.action === "accept") await register(db, v, c.supplierDecision);
    await db.query("commit");
    return reply({ version });
  } catch (err) {
    await db.query("rollback");
    throw err;
  }
}
