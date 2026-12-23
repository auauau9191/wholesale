import { createFileRoute, redirect } from "@tanstack/react-router";
import PageHead from "@/components/shell/PageHead";
import Requests from "@/components/access/Requests";
export const Route = createFileRoute("/_authed/admin/requests")({
  beforeLoad: ({ context }) => {
    if (context.user.role !== "admin") throw redirect({ to: "/admin" });
  },
  head: () => ({ meta: [{ title: "Account requests · Lotwise" }] }),
  component: () => (
    <div className="lw-help-content">
      <PageHead
        title="Account requests"
        note="Review support messages and deletion requests. Replies appear in the member’s support page."
      />
      <Requests queue />
    </div>
  ),
});
