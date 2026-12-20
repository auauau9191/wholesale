import { createFileRoute } from "@tanstack/react-router";
import { serverEnv } from "@/lib/backend/client.server";
import { memberPreviewResponse } from "@/lib/memberPreview.server";

export const Route = createFileRoute("/api/member-preview")({
  server: {
    handlers: {
      GET: ({ context, request }) =>
        memberPreviewResponse(
          serverEnv("LOTWISE_MEMBER_PREVIEW") === "1",
          () => context.getBase44(),
          new URL(request.url).searchParams.get("section"),
        ),
    },
  },
});
