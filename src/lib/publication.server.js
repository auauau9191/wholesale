import { z } from "zod";
import { readerAddress } from "./handoffPreview.server.js";
import { desk, propose, inspect, decide } from "../../handoff/review.js";

function response(status, value = null) {
  return Response.json(value, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function publicationResponse(request, enabled, address, authenticate, connect) {
  if (!enabled) return response(404);
  let db;
  try {
    const target = readerAddress(address).replace("lotwise_handoff_reader@", "lotwise_handoff_review@");
    const actor = await authenticate();
    if (actor?.role !== "admin" || !z.uuid().safeParse(actor.id).success) return response(403);
    // The header can veto a stale tab. Only the verified account supplies the actor.
    if (request.headers.get("X-Review-Session") !== actor.id) return response(403);
    db = connect(target);
    const ok = (data) => response(200, { viewer: actor.id, data });
    if (request.method === "GET") {
      const id = new URL(request.url).searchParams.get("proposal");
      return ok(id === null ? await desk(db, actor.id) : await inspect(db, actor.id, id));
    }
    if (request.method !== "POST" || request.headers.get("content-type") !== "application/json")
      return response(400);
    const payload = await request.text();
    if (payload.length > 512000) return response(413);
    const input = JSON.parse(payload);
    return ok(input?.selections ? await propose(db, actor.id, input) : await decide(db, actor.id, input));
  } catch (error) {
    if (error instanceof z.ZodError || error instanceof SyntaxError) return response(400);
    if (error.status === 401) return response(401);
    if (error.status === 403 || error.message === "access") return response(403);
    if (
      [
        "duplicate",
        "stale",
        "conflict",
        "changed",
        "decided",
        "not-independent",
        "ineligible",
        "missing",
        "colour",
      ].includes(error.message)
    )
      return response(409);
    return response(503);
  } finally {
    await db?.end();
  }
}
