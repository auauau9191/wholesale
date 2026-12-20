import { singleRow } from "./catalogueEvidence.server.js";

// The same email or business code can occur in demo and imported data.
// A personal history must have one unambiguous dataset, even on older pages.
export async function historyScope(db, email) {
  const profile = email && (await singleRow(db.entities.MemberProfile, { user_email: email }));
  if (!profile || profile.user_email !== email || typeof profile.is_demo !== "boolean") {
    throw Object.assign(new Error("Member history unavailable"), { status: 403 });
  }
  return { user_email: email, is_demo: profile.is_demo };
}

export async function scopedHistoryRead(client, name, email, op, args) {
  const scope = await historyScope(client, email);
  const entity = client.entities[name];
  if (op === "get") {
    const row = await singleRow(entity, { ...scope, id: String(args[0]) });
    if (!row) throw Object.assign(new Error("Record not found"), { status: 404 });
    return row;
  }
  if (op === "list") return entity.filter(scope, ...args);
  const [query, ...options] = args;
  return entity.filter({ $and: [scope, query ?? {}] }, ...options);
}
