import { createFileRoute } from "@tanstack/react-router";
import { serverEnv } from "@/lib/backend/client.server";
import { createConnection } from "@/lib/backend/db.server";
import { readHandoff } from "@/lib/handoffPreview.server";
import { memberPreviewResponse } from "@/lib/memberPreview.server";

export const Route = createFileRoute("/api/member-preview")({
  server: {
    handlers: {
      GET: ({ context, request }) =>
        memberPreviewResponse(
          serverEnv("LOTWISE_MEMBER_PREVIEW") === "1",
          () => context.getBase44(),
          new URL(request.url).searchParams.get("section"),
          serverEnv("LOTWISE_HANDOFF_PREVIEW") === "1"
            ? () => readHandoff(serverEnv("DATABASE_URL"), createConnection)
            : null,
        ),
    },
  },
});
