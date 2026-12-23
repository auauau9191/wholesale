import { createFileRoute } from "@tanstack/react-router";
import { serverEnv } from "@/lib/backend/client.server";
import { createConnection } from "@/lib/backend/db.server";
import { publicationResponse } from "@/lib/publication.server";

const handle = ({ request, context }) =>
  publicationResponse(
    request,
    ["LOTWISE_MEMBER_PREVIEW", "LOTWISE_HANDOFF_PREVIEW", "LOTWISE_REVIEW_DESK"].every(
      (key) => serverEnv(key) === "1",
    ),
    serverEnv("DATABASE_URL"),
    () => context.getBase44().auth.me(),
    createConnection,
  );

export const Route = createFileRoute("/api/publication")({
  server: { handlers: { GET: handle, POST: handle } },
});
