import { createFileRoute } from "@tanstack/react-router";
import { requireUserRoute } from "@/lib/auth-middleware";
import { serverEnv } from "@/lib/backend/client.server";

async function respond({ context, request }) {
  if (serverEnv("LOTWISE_REQUESTS") !== "1") return Response.json({ error: "Unavailable" }, { status: 503 });
  let action;
  if (request.method === "POST") {
    if (
      request.headers.get("content-type") !== "application/json" ||
      (request.headers.has("origin") && request.headers.get("origin") !== new URL(request.url).origin)
    ) {
      return Response.json({ error: "Invalid request" }, { status: 400 });
    }
    if (request.headers.get("X-Lotwise-Viewer") !== context.user.id)
      return Response.json({ error: "Account changed" }, { status: 409 });
    const reader = request.body?.getReader();
    const bytes = new Uint8Array(8192);
    let offset = 0;
    while (reader) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.length + offset > bytes.length) {
        await reader.cancel();
        return Response.json({ error: "Message too long" }, { status: 413 });
      }
      bytes.set(value, offset);
      offset += value.length;
    }
    let body;
    try {
      body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, offset)));
    } catch {
      body = null;
    }
    if (!body || typeof body !== "object" || Array.isArray(body))
      return Response.json({ error: "Invalid command" }, { status: 400 });
    action = body;
  } else action = new URL(request.url).searchParams.has("queue") ? "queue" : "mine";
  try {
    const data = await context.getBase44().requests(action);
    return Response.json({ viewer: context.user.id, data });
  } catch (error) {
    const status = [400, 401, 403, 409].includes(error.status) ? error.status : 503;
    return Response.json({ error: "Unavailable" }, { status });
  }
}
export const Route = createFileRoute("/api/requests")({
  server: { middleware: [requireUserRoute], handlers: { GET: respond, POST: respond } },
});
