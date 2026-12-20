import { createFileRoute } from "@tanstack/react-router";
import { databaseResponse } from "@/lib/backend/browserPolicy.server";

export const Route = createFileRoute("/api/db")({
  server: {
    handlers: {
      POST: ({ request, context }) => databaseResponse(request, () => context.getBase44()),
    },
  },
});
