// Trusted staff process only. The caller binds actor from verified identity,
// never from a proposal. Use one dedicated pg.Client per operation.
import { z } from "zod";

const id = z.uuid();
const selection = z.strictObject({
  spec: z.string().regex(/^[A-Z0-9-]{1,48}$/),
  colour: z.string().trim().min(1).max(120),
});
const submission = z.strictObject({
  id,
  base: z.int().nonnegative(),
  selections: z.array(selection).min(1).max(2000),
});
const decision = z.strictObject({
  request: id,
  proposal: id,
  action: z.enum(["approve", "return", "withdraw"]),
  reason: z.string().trim().min(2).max(240),
});

function check(ok, code) {
  if (!ok) throw new Error(code);
}

async function transaction(db, actor, publisher, run) {
  id.parse(actor);
  await db.query("begin");
  try {
    // Two approvals cannot observe the same head and both replace it.
    await db.query("select pg_advisory_xact_lock('handoff.events'::regclass::oid::bigint)");
    const reviewer = (await db.query("select publisher from handoff.reviewers where id=$1", [actor])).rows[0];
    check(reviewer && (!publisher || reviewer.publisher), "access");
    const head = (await db.query("select * from handoff.head")).rows[0];
    const result = await run(head);
    await db.query("commit");
    return result;
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}

async function candidates(db, specs, publisher = null) {
  const { rows } = await db.query(
    `select c.item, c.actor=$2 or c.owner=$2 or c.partner=$2 or exists (
        select 1 from handoff.contributors e join handoff.reviewers s on s.id=$2
        where e.visit=c.visit and (e.actor=s.id or e.partner_code=s.code)
      ) as involved
      from handoff.candidates c where c.spec=any($1::text[])`,
    [specs, publisher],
  );
  const bySpec = new Map(rows.map((r) => [r.item.spec, r.item]));
  check(bySpec.size === specs.length && rows.length === specs.length, "ineligible");
  if (publisher) check(!rows.some((r) => r.involved), "not-independent");
  return specs.map((spec) => bySpec.get(spec));
}

const summary = ({ id, base, items }) => ({
  id,
  base,
  products: items.length,
  suppliers: new Set(items.map((p) => p.supplier)).size,
  categories: new Set(items.map((p) => p.category)).size,
});

// A submitted list is the whole proposed catalogue, never an incremental patch.
export async function propose(db, actor, input) {
  const { id, base, selections } = submission.parse(input);
  const specs = selections.map((s) => s.spec);
  check(new Set(specs).size === specs.length, "duplicate");
  return transaction(db, actor, false, async (head) => {
    const prior = (await db.query("select * from handoff.proposals where id=$1", [id])).rows[0];
    if (prior) {
      check(
        prior.author === actor &&
          prior.base === base &&
          prior.items.length === selections.length &&
          prior.items.every((p, i) => p.spec === specs[i] && p.colour === selections[i].colour),
        "conflict",
      );
      return summary(prior);
    }
    check(base === (head?.seq ?? 0), "stale");
    const items = await candidates(db, specs);
    // The author must explicitly confirm that each variant denotes this colour.
    check(
      items.every((p, i) => p.colour === selections[i].colour),
      "colour",
    );
    await db.query("insert into handoff.proposals(id,author,base,items) values($1,$2,$3,$4)", [
      id,
      actor,
      base,
      JSON.stringify(items),
    ]);
    return summary({ id, base, items });
  });
}

export async function inspect(db, actor, proposal) {
  id.parse(proposal);
  return transaction(db, actor, false, async (head) => {
    const row = (await db.query("select * from handoff.proposals where id=$1", [proposal])).rows[0];
    check(row, "missing");
    // Compare against the entire last approval, including items currently
    // hidden by a hold. A temporarily ineligible product is still a removal.
    const previous =
      head?.action === "approve"
        ? (await db.query("select items from handoff.proposals where id=$1", [head.proposal])).rows[0].items
        : [];
    const existing = new Map(previous.map((p) => [p.id, p]));
    const incoming = new Set(row.items.map((p) => p.id));
    return {
      ...summary(row),
      generation: head?.seq ?? 0,
      adds: row.items
        .filter((p) => !existing.has(p.id))
        .map((p) => p.id)
        .sort(),
      changes: row.items
        .filter((p) => existing.has(p.id) && JSON.stringify(p) !== JSON.stringify(existing.get(p.id)))
        .map((p) => p.id)
        .sort(),
      removes: [...existing.keys()].filter((id) => !incoming.has(id)).sort(),
      items: row.items.map(({ proof: _proof, ...item }) => item),
    };
  });
}

export async function decide(db, actor, input) {
  const { request, proposal, action, reason } = decision.parse(input);
  return transaction(db, actor, true, async (head) => {
    const prior = (await db.query("select * from handoff.events where request_id=$1", [request])).rows[0];
    if (prior) {
      check(
        prior.actor === actor &&
          prior.proposal === proposal &&
          prior.action === action &&
          prior.reason === reason,
        "conflict",
      );
      return prior.seq;
    }
    const row = (await db.query("select * from handoff.proposals where id=$1", [proposal])).rows[0];
    check(row, "missing");
    if (action === "withdraw") {
      check(head?.action === "approve" && head.proposal === proposal, "stale");
    } else {
      check(actor !== row.author, "not-independent");
      check(
        !(await db.query("select 1 from handoff.events where proposal=$1", [proposal])).rowCount,
        "decided",
      );
      if (action === "approve") {
        check(row.base === (head?.seq ?? 0), "stale");
        check(
          (await db.query("select 1 from handoff.reviewers where id=$1", [row.author])).rowCount,
          "access",
        );
        const current = await candidates(
          db,
          row.items.map((p) => p.spec),
          actor,
        );
        // Both objects came from jsonb. Compare the exact ordered set including provenance.
        check(JSON.stringify(current) === JSON.stringify(row.items), "changed");
      }
    }
    const { rows } = await db.query(
      "insert into handoff.events(request_id,proposal,author,actor,action,reason) values($1,$2,$3,$4,$5,$6) returning seq",
      [request, proposal, row.author, actor, action, reason],
    );
    return rows[0].seq;
  });
}
