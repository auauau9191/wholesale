import { z } from "zod";
const note = z.string().trim().min(1).max(1000);
const command = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("delete-request"), confirm: z.literal(true) }),
  z.strictObject({ op: z.literal("ask"), topic: z.enum(["support", "correction"]), body: note }),
  z.strictObject({ op: z.literal("withdraw"), id: z.uuid() }),
  z.strictObject({ op: z.literal("review"), id: z.uuid() }),
  z.strictObject({ op: z.literal("answer"), id: z.uuid(), reply: note }),
]);
const ownFields = "id, topic, state, body, opened_at, changed_at, reply";
const reject = (status) => {
  throw Object.assign(new Error("Request unavailable"), { status });
};

// Every decision is one database operation. An administrator can triage a deletion,
// but cannot mark it done, delete any data or decide their own request through this API.
export async function requests(conn, actor, action) {
  if (!actor?.id) reject(401);
  const uid = actor.id;
  if (action === "mine")
    return (
      await conn.query(
        `select ${ownFields} from lotwise_service.request where owner_id=$1
       order by (state in ('open','review')) desc, changed_at desc, id limit 30`,
        [uid],
      )
    ).rows;
  if (action === "summary") {
    if (actor.role !== "admin") reject(403);
    return (
      await conn.query(
        `select count(*)::int as waiting, count(*) filter(where topic='deletion')::int as deletions
      from lotwise_service.request where owner_id<>$1 and state='open'`,
        [uid],
      )
    ).rows[0];
  }
  if (action === "queue") {
    if (actor.role !== "admin") reject(403);
    return (
      await conn.query(
        `select r.id,r.topic,r.state,r.body,r.opened_at,r.changed_at,u.email,(r.reviewed_by=$1) as assigned
       from lotwise_service.request r join public.users u on u.id=r.owner_id
       where r.owner_id<>$1 and r.state in ('open','review')
       order by (r.state='open') desc, (r.reviewed_by=$1) desc, r.opened_at, r.id limit 200`,
        [uid],
      )
    ).rows;
  }
  const payload = command.safeParse(action);
  if (!payload.success) reject(400);
  const input = payload.data;
  let result;
  if (input.op === "ask" || input.op === "delete-request") {
    result = await conn.query(
      `insert into lotwise_service.request as r(owner_id, topic, body)
       select $1,$2,$3 where (select count(*) from lotwise_service.request
         where owner_id=$1 and opened_at>now()-interval '24 hours') < 12
       on conflict (owner_id, topic) where state in ('open','review')
       do update set body=r.body where r.body=excluded.body
       returning ${ownFields}`,
      [uid, input.topic ?? "deletion", input.body ?? ""],
    );
  } else if (input.op === "withdraw") {
    result = await conn.query(
      `update lotwise_service.request set state='withdrawn',changed_at=now()
       where id=$1 and owner_id=$2 and state in ('open','review') returning ${ownFields}`,
      [input.id, uid],
    );
  } else {
    if (actor.role !== "admin") reject(403);
    result = await conn.query(
      `update lotwise_service.request set state=$3,reviewed_by=$2,reply=$4,changed_at=now()
       where id=$1 and owner_id<>$2 and
       ((state='open' and $3='review') or
        (state='review' and reviewed_by=$2 and topic<>'deletion' and $3='answered'))
       returning ${ownFields}`,
      [input.id, uid, input.op === "review" ? "review" : "answered", input.reply ?? null],
    );
  }
  return result.rows[0] ?? reject(409);
}
