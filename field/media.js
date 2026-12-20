import { Buffer } from "node:buffer";
import { z } from "zod";
import { MAX_FILE, PART } from "../src/field/model.js";

export const canRead = "(v.owner=$1 or v.partner=$1 or ($2='reviewer' and v.status <> 'draft'))";
export const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const descriptor = z.strictObject({ id: z.uuid(), bytes: z.int().positive().max(MAX_FILE), digest });
export const reply = (data, status = 200) =>
  Response.json(data, { status, headers: { "cache-control": "private, no-store" } });
export function check(ok, status, code) {
  if (!ok) throw Object.assign(new Error(code), { fieldError: status });
}
export async function parse(request) {
  check(request.headers.get("content-type")?.startsWith("application/json"), 415, "invalid");
  const raw = await request.text();
  check(raw.length <= 512000, 413, "invalid");
  return JSON.parse(raw);
}

async function checksum(bytes) {
  const data = await crypto.subtle.digest("SHA-256", bytes);
  return Buffer.from(data).toString("hex");
}

// No public URLs or user-controlled names. An acknowledged part cannot be
// overwritten. A retry after a lost DB acknowledgement verifies the old bytes.
async function readObject(bucket, key, hash, expected) {
  const obj = await bucket.get(key);
  check(obj && obj.size === expected, 503, "integrity");
  const bytes = await obj.arrayBuffer();
  check((await checksum(bytes)) === hash, 409, "integrity");
  return bytes;
}
async function writeObject(bucket, key, hash, bytes) {
  const saved = await bucket.put(key, bytes, {
    onlyIf: new Headers({ "If-None-Match": "*" }),
    sha256: hash,
  });
  if (!saved) await readObject(bucket, key, hash, bytes.byteLength);
}

export async function fileRequest(db, staff, request, path, env) {
  if (path === "/api/files" && request.method === "POST") {
    check(staff.role === "operator", 403, "denied");
    const { id, bytes, digest } = descriptor.parse(await parse(request));
    await db.query(
      "insert into field.files(id,owner,bytes,digest,storage) values($1,$2,$3,$4,$5) on conflict do nothing",
      [id, staff.id, bytes, digest, env.FIELD_STORAGE],
    );
    const file = (
      await db.query(
        "select cardinality(hashes) as next from field.files where id=$1 and owner=$2 and bytes=$3 and digest=$4",
        [id, staff.id, bytes, digest],
      )
    ).rows[0];
    check(file, 409, "conflict");
    return reply(file);
  }
  const parts = path.match(/^\/api\/files\/([a-f0-9-]+)\/(\d{1,3})$/);
  check(parts, 404, "route");
  const id = z.uuid().parse(parts[1]);
  const i = Number(parts[2]);
  const file = (
    await db.query(
      "select f.*, v.version, v.status from field.files f left join field.visits v on f.visit=v.id where f.id=$3" +
        " and (f.owner=$1 or (" +
        canRead +
        " and v.body->'files' @> jsonb_build_array(jsonb_build_object('id',f.id))))",
      [staff.id, staff.role, id],
    )
  ).rows[0];
  check(file && i < Math.ceil(file.bytes / PART), 404, "unavailable");
  const external = file.storage === "private-r2";
  if (external) check(env.FIELD_MEDIA, 503, "setup");
  const key = "field/v1/" + file.id + "/" + i;
  const expected = Math.min(PART, file.bytes - i * PART);
  if (request.method === "GET") {
    check(file.hashes[i], 404, "unavailable");
    const obj = external
      ? { body: await readObject(env.FIELD_MEDIA, key, file.hashes[i], expected) }
      : (await db.query("select content as body from field.parts where file=$1 and part=$2", [id, i]))
          .rows[0];
    check(obj, 503, "retry");
    if (staff.role === "reviewer" && file.status === "submitted") {
      await db.query(
        "insert into field.reads(file, reviewer, version, next_part) values($1,$2,$3,case when $4::int=0 then 1 else 0 end)" +
          " on conflict(file, reviewer, version) do update set next_part=$4+1 where field.reads.next_part=$4",
        [id, staff.id, file.version, i],
      );
    }
    return new Response(obj.body, {
      headers: {
        "Content-Type": "application/octet-stream",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": "attachment",
      },
    });
  }
  check(request.method === "PUT" && file.owner === staff.id && staff.role === "operator", 403, "denied");
  check(i <= file.hashes.length, 409, "retry");
  check(Number(request.headers.get("content-length")) === expected, 400, "integrity");
  const bytes = await request.arrayBuffer();
  const hash = await checksum(bytes);
  check(bytes.byteLength === expected && hash === request.headers.get("x-part-sha"), 400, "integrity");
  if (i === file.hashes.length) {
    if (external) await writeObject(env.FIELD_MEDIA, key, hash, bytes);
    await db.query("begin");
    try {
      const ack = await db.query(
        "update field.files set hashes=array_append(hashes,$1) where id=$2 and cardinality(hashes)=$3",
        [hash, id, i],
      );
      if (ack.rowCount && !external) {
        await db.query("insert into field.parts(file,part,content) values($1,$2,$3)", [
          id,
          i,
          Buffer.from(bytes),
        ]);
      }
      await db.query("commit");
    } catch (e) {
      await db.query("rollback");
      throw e;
    }
  }
  const saved = (await db.query("select hashes from field.files where id=$1", [id])).rows[0];
  check(saved.hashes[i] === hash, 409, "integrity");
  return reply({ next: saved.hashes.length });
}
