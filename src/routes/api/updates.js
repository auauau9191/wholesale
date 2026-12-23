import { createFileRoute } from "@tanstack/react-router";
import { requireUserRoute } from "@/lib/auth-middleware";
import { memberUpdates } from "@/lib/updates.server";
export const Route = createFileRoute("/api/updates")({
  server: {
    middleware: [requireUserRoute],
    handlers: {
      GET: async ({ context }) => {
        try {
          return Response.json(await memberUpdates(context.getBase44()));
        } catch (e) {
          return Response.json(
            { error: "Updates unavailable" },
            { status: [401, 403].includes(e.status) ? e.status : 503 },
          );
        }
      },
    },
  },
});
