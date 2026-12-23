import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import DataBlock from "@/components/shell/DataBlock";
import WorkspaceLead from "@/components/shell/WorkspaceLead";
import { useHubScope } from "@/components/shell/HubScope";
import CountUp from "@/components/motion/CountUp";
import { getOverview } from "@/lib/console-pages-fns";
import { formatAudWhole } from "@/lib/format";
import { useAdminT } from "@/lib/adminI18n";

const TILES = [
  ["pending_members", "/admin/members"],
  ["active_members", "/admin/members"],
  ["to_send", "/admin/sample-requests"],
  ["samples_out", "/admin/sample-requests"],
  ["decisions_overdue", "/admin/sample-requests"],
  ["qc_hold", "/admin/sample-inventory"],
  ["in_stock", "/admin/sample-inventory"],
  ["containers_this_week", "/admin/containers"],
  ["orders_in_production", "/admin/orders"],
  ["live_suppliers", "/admin/suppliers"],
];
const ALERT = new Set(["decisions_overdue", "pending_members"]);

export const Route = createFileRoute("/_authed/admin/")({
  head: () => ({ meta: [{ title: "Overview · Lotwise" }] }),
  component: OverviewPage,
});

function OverviewPage() {
  const { t, lang } = useAdminT();
  const { hub } = useHubScope();
  const { user } = Route.useRouteContext();
  const { data, isLoading, error } = useQuery({
    queryKey: ["overview", user.id, hub],
    refetchInterval: 120000,
    queryFn: () => getOverview({ data: { hub } }),
  });
  const c = data?.counts;

  return (
    <div className="space-y-6">
      <WorkspaceLead
        dark
        title={t("page.overview.title")}
        image="/media/images/hub-team-at-racks-800.jpg"
        caption={lang === "tr" ? "Temsilî fotoğraf" : "Illustrative photograph"}
        note={
          c
            ? t("page.overview.noteCount", {
                send: c.to_send,
                pending: c.pending_members,
                overdue: c.decisions_overdue,
              })
            : t("page.overview.note")
        }
      >
        <Link to="/admin/sample-requests" className="lw-action">
          {t("nav.requests")} <span aria-hidden="true">→</span>
        </Link>
      </WorkspaceLead>
      {user.role==="admin" && (data?.attention?.unavailable || data?.attention?.waiting>0) && (
        <p role="status">
          <Link className="lw-action" to="/admin/requests">
            {data.attention.unavailable
              ? t("inbox.unavailable")
              : t("inbox.attention",data.attention)} <span aria-hidden="true">→</span>
          </Link>
        </p>
      )}
      {isLoading ? <DataBlock state="loading" /> : null}
      {error ? <DataBlock state="error" note={error.message} /> : null}
      {c ? (
        <>
          <section className="lw-tiles lw-metrics">
            {TILES.filter(
              ([key]) => key !== "live_suppliers" || user.role === "admin",
            ).map(([key, to]) => (
              <Link key={key} to={to} className="lw-tile">
                <p className="text-body text-app-meta">
                  {t(`page.overview.tile.${key}`)}
                </p>
                <p
                  className={`lw-value tabular ${ALERT.has(key) && c[key] ? "text-alert" : ""}`}
                >
                  <CountUp value={c[key]} />
                </p>
              </Link>
            ))}
          </section>
          {data.money ? (
            <section className="lw-commission">
              <p className="text-label text-app-meta">
                {t("page.overview.commission")}
              </p>
              <p className="lw-value tabular">
                {formatAudWhole(data.money.commission_month)}
              </p>
              <p className="mt-2 text-label text-app-meta">
                {t("page.overview.commissionNote", {
                  count: data.money.commission_records,
                })}
              </p>
            </section>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
