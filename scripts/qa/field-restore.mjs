// Exercise only a disposable local fixture. Never dump a hosted database.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";

export async function inventory(db, schema = "field") {
  assert.ok(["field", "warehouse", "pilot", "expansion", "handoff"].includes(schema));
  const { rows } = await db.query("select tablename from pg_tables where schemaname=$1 order by tablename", [
    schema,
  ]);
  const result = {};
  for (const { tablename } of rows) {
    assert.match(tablename, /^[a-z_]+$/);
    // Compare every row, including event snapshots, ACL mappings and binary parts.
    result[tablename] = (
      await db.query(
        "select encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex') as digest from " +
          schema +
          "." +
          tablename +
          " t order by digest",
      )
    ).rows;
  }
  result.sequences = (
    await db.query(
      "select sequencename,last_value from pg_sequences where schemaname=$1 order by sequencename",
      [schema],
    )
  ).rows;
  return result;
}

export async function restoreDrill(admin, source, stock = false, pilot = false, expand = false) {
  assert.match(source, /^postgresql:\/\/postgres@127\.0\.0\.1:\d+\/postgres$/);
  const name = "restore_" + randomUUID().replaceAll("-", "");
  const target = source.replace(/\/postgres$/, "/" + name);
  const directory = mkdtempSync(join(tmpdir(), "field-recovery-"));
  const archive = join(directory, "fixture.dump");
  const db = new pg.Client(target);
  let created = false;
  try {
    const before = await inventory(admin);
    assert.ok(before.supplier_visits.length && before.parts.length && before.events.length);
    const expansionRows = expand && (await inventory(admin, "expansion"));
    const pilotRows = pilot && (await inventory(admin, "pilot"));
    const warehouse = stock && (await inventory(admin, "warehouse"));
    const positions =
      "select code,eligible,available,held,committed,free,sealed,incoming,moved,source_batch from warehouse.positions order by code";
    const balances = stock && (await admin.query(positions)).rows;
    if (stock)
      assert.ok(
        warehouse.units.length &&
          warehouse.events.length &&
          warehouse.orders.length &&
          warehouse.receipts.length,
      );
    execFileSync("pg_dump", [
      "--no-password",
      "--format=custom",
      "--schema=field",
      ...(expand ? ["--schema=expansion"] : []),
      ...(pilot ? ["--schema=pilot"] : []),
      ...(stock ? ["--schema=warehouse"] : []),
      "--file",
      archive,
      source,
    ]);
    await admin.query("create database " + name + " template template0");
    created = true;
    execFileSync("pg_restore", [
      "--no-password",
      "--single-transaction",
      "--exit-on-error",
      "--dbname",
      target,
      archive,
    ]);
    await db.connect();
    assert.deepEqual(await inventory(db), before);
    if (expand) assert.deepEqual(await inventory(db, "expansion"), expansionRows);
    if (pilot) assert.deepEqual(await inventory(db, "pilot"), pilotRows);
    if (stock) assert.deepEqual(await inventory(db, "warehouse"), warehouse);
    const check = await db.query(`
      select count(*) as bad from field.files f
      left join lateral (select count(*) as n, sum(octet_length(p.content)) as bytes,
        array_agg(encode(sha256(p.content),'hex') order by p.part) as parts,
        encode(sha256(string_agg(p.content,''::bytea order by p.part)),'hex') as digest
        from field.parts p where p.file=f.id) media on true
      where f.visit is not null and
       (media.bytes is distinct from f.bytes or media.digest is distinct from f.digest or media.parts is distinct from f.hashes)`);
    assert.equal(Number(check.rows[0].bad), 0);
    await db.query("set role lotwise_field_worker");
    if (expand) {
      assert.ok(
        expansionRows.shortlist.length && expansionRows.decisions.length && expansionRows.observations.length,
      );
      assert.equal((await db.query("select count(*)::int as n from expansion.catalogue")).rows[0].n, 360);
      assert.ok(
        expansionRows.plans.length &&
          expansionRows.recommendations.length &&
          expansionRows.assessments.length,
      );
      for (const table of ["managers", "recommendations", "assessments"]) {
        await assert.rejects(
          db.query(
            "update expansion." +
              table +
              " set " +
              (table === "managers" ? "staff=staff" : "id=id") +
              " where false",
          ),
          { code: "42501" },
        );
      }
      await assert.rejects(
        db.query("insert into expansion.managers(staff) select id from field.staff where false"),
        { code: "42501" },
      );
      for (const table of [
        "plans",
        "managers",
        "recommendations",
        "assessments",
        "partners",
        "access",
        "sources",
        "listings",
        "demand",
        "observations",
        "proposals",
        "decisions",
      ]) {
        await assert.rejects(db.query("delete from expansion." + table + " where false"), { code: "42501" });
      }
      await assert.rejects(db.query("update expansion.sources set revoked_at=null where false"), {
        code: "42501",
      });
      console.log("PASS restored launch catalogue, private workspaces, decisions and source permissions");
    }
    if (pilot) {
      assert.ok(pilotRows.accepted.length && pilotRows.events.length && pilotRows.proofs.length);
      for (const name of ["offers", "proofs", "accepted", "events", "approvals", "invoices", "notices"]) {
        await assert.rejects(db.query("delete from pilot." + name + " where false"), { code: "42501" });
      }
      await assert.rejects(db.query("update pilot.accepted set snapshot='{}' where false"), {
        code: "42501",
      });
      await assert.rejects(db.query("insert into pilot.proofs select * from pilot.proofs where false"), {
        code: "42501",
      });
      await assert.rejects(db.query("insert into pilot.notices select * from pilot.notices where false"), {
        code: "42501",
      });
      await db.query("reset role");
      await db.query("set role lotwise_pilot_import");
      assert.ok((await db.query("select id from pilot.notices")).rowCount);
      for (const denied of [
        "select snapshot from pilot.accepted",
        "select command from pilot.events",
        "select * from pilot.access",
        "update pilot.notices set kind='release' where false",
        "delete from pilot.proofs where false",
        "insert into pilot.events default values",
      ]) {
        await assert.rejects(db.query(denied), { code: "42501" });
      }
      await db.query("reset role");
      await db.query("set role lotwise_field_worker");
      console.log(
        "PASS restored pilot snapshots and notices, restricted independent importer and Worker permissions",
      );
    }
    if (stock) {
      assert.deepEqual((await db.query(positions)).rows, balances);
      for (const table of ["rights", "receipts", "specs", "access", "events"]) {
        await assert.rejects(db.query("delete from warehouse." + table + " where false"), { code: "42501" });
      }
      await assert.rejects(db.query("update warehouse.units set kind='sample' where false"), {
        code: "42501",
      });
      await assert.rejects(db.query("update warehouse.receipts set amount=1 where false"), { code: "42501" });
      console.log("PASS restored warehouse rows, positions, linked receipts and protected write permissions");
    }
    assert.equal(
      (await db.query("select * from field.supplier_visits")).rowCount,
      before.supplier_visits.length,
    );
    await assert.rejects(db.query("update field.staff set active=false where false"), { code: "42501" });
    await assert.rejects(db.query("delete from field.events where false"), { code: "42501" });
    await assert.rejects(db.query("update field.suppliers set legal_key='dummy' where false"), {
      code: "42501",
    });
    await assert.rejects(
      db.query(
        "insert into field.files(id,owner,bytes,digest) select gen_random_uuid(),id,1,repeat('0',64) from field.staff limit 1",
      ),
      { code: "LW064" },
    );
    console.log(
      "PASS isolated pg_dump / pg_restore, record and media digests, sequences, role permissions and capacity trigger",
    );
  } finally {
    await db.end();
    if (created) await admin.query("drop database " + name);
    rmSync(directory, { recursive: true, force: true });
  }
}
