// Restore a disposable database, including decision history and permissions.
// The restored copy alone is allowed to change during the rollback exercise.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import pg from "pg";
import { inventory } from "./field-restore.mjs";
import { propose, decide } from "../../handoff/review.js";

const schemas = ["field", "warehouse", "expansion", "handoff"];
const catalogue = "select * from handoff.member_catalogue order by id";
async function snapshot(db) {
  const result = {};
  for (const schema of schemas) result[schema] = await inventory(db, schema);
  return result;
}

export async function restoreCatalogue({ db, url, people }, expected) {
  assert.match(url, /^postgresql:\/\/postgres@127\.0\.0\.1:\d+\/handoff_qa_[a-f0-9]{32}$/);
  const name = "restore_" + randomUUID().replaceAll("-", "");
  const target = url.replace(/handoff_qa_\w+$/, name);
  const copy = new pg.Client(target);
  const reader = new pg.Client(target.replace("postgres@", "lotwise_handoff_reader@"));
  const writer = new pg.Client(target.replace("postgres@", "lotwise_handoff_review@"));
  const before = await snapshot(db);
  const original = (await db.query(catalogue)).rows;
  assert.equal(original.length, expected);
  const folder = mkdtempSync(join(tmpdir(), "catalogue-recovery-"));
  const archive = join(folder, "fixture.dump");
  let created = false;
  try {
    execFileSync("pg_dump", ["--no-password", "--format=custom", "--file", archive, url]);
    await db.query("create database " + name + " template template0");
    created = true;
    execFileSync("pg_restore", [
      "--no-password",
      "--single-transaction",
      "--exit-on-error",
      "--dbname",
      target,
      archive,
    ]);
    await copy.connect();
    const restored = await snapshot(copy);
    assert.deepEqual(restored, before);
    const checkDecisions = (latest) => {
      assert.ok(latest?.events?.length, "Missing independent decision history");
      assert.deepEqual(restored.handoff.events, latest.events, "Decision history changed since backup");
    };
    checkDecisions(before.handoff);
    assert.throws(() => checkDecisions(null), /Missing independent/);
    await reader.connect();
    await writer.connect();
    assert.deepEqual((await reader.query(catalogue)).rows, original);
    await assert.rejects(reader.query("select * from handoff.proposals"), { code: "42501" });
    await assert.rejects(writer.query("delete from handoff.events"), { code: "42501" });
    await assert.rejects(writer.query("select * from field.files"), { code: "42501" });
    const head = (await writer.query("select * from handoff.head")).rows[0];
    const withdraw = {
      proposal: head.proposal,
      action: "withdraw",
      reason: "Isolation drill",
      request: randomUUID(),
    };
    if (expected) {
      assert.equal(head.action, "approve");
      const seq = await decide(writer, people.review3, withdraw);
      assert.ok(seq > head.seq);
      assert.equal(await decide(writer, people.review3, withdraw), seq);
      assert.equal((await reader.query(catalogue)).rowCount, 0);
    } else {
      assert.equal(head.action, "withdraw");
      await assert.rejects(decide(writer, people.review3, withdraw), /stale/);
      const current = (await writer.query("select items from handoff.proposals where id=$1", [head.proposal]))
        .rows[0];
      const id = randomUUID();
      await propose(writer, people.review, {
        id,
        base: head.seq,
        selections: current.items.map(({ spec, colour }) => ({ spec, colour })),
      });
      const approval = {
        proposal: id,
        action: "approve",
        reason: "Rechecked after restore",
        request: randomUUID(),
      };
      await assert.rejects(decide(writer, people.review, approval), /not-independent/);
      assert.equal((await reader.query(catalogue)).rowCount, 0);
      assert.ok((await decide(writer, people.review3, approval)) > head.seq);
      assert.deepEqual(
        (await reader.query(catalogue)).rows.map((p) => p.id).sort(),
        current.items.map((p) => p.id).sort(),
      );
      await assert.rejects(decide(writer, people.review3, withdraw), /stale/);
    }
    // The copy now represents a later timeline. Its fresh decision must
    // invalidate the earlier archive, even when that archive was complete.
    const later = await inventory(copy, "handoff");
    assert.throws(() => checkDecisions(later), /Decision history changed/);
    assert.deepEqual(await snapshot(db), before);
    assert.deepEqual((await db.query(catalogue)).rows, original);
    console.log(
      "PASS restored " +
        expected +
        " visible products, exact evidence and permissions, audited rollback confined to the copy",
    );
    return { visible: original.length, rollback: (await reader.query(catalogue)).rowCount };
  } finally {
    try {
      await Promise.all([copy.end(), reader.end(), writer.end()]);
      if (created) await db.query("drop database " + name + " with (force)");
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }
}
