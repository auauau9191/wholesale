import { useReleaseFeatures } from "@/services/releaseFeatures";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useAdminT } from "@/lib/adminI18n";
import PageHead from "@/components/shell/PageHead";
import Requests from "@/components/access/Requests";
export const Route = createFileRoute("/_authed/admin/requests")({
  beforeLoad: ({ context }) => {
    if (context.user.role !== "admin") throw redirect({ to: "/admin" });
  },
  head: () => ({ meta: [{ title: "Account requests · Lotwise" }] }),
  component: StaffRequests,
});
function StaffRequests() {
  const { t, lang } = useAdminT();
  const { requests } = useReleaseFeatures();
  if (!requests) return <PageHead title={t("nav.accountRequests")} note={t("inbox.paused")} />;
  return (
    <div className="lw-help-content">
      <PageHead title={t("nav.accountRequests")} note={t("inbox.note")} />
      <Requests queue t={t} lang={lang} />
    </div>
  );
}
