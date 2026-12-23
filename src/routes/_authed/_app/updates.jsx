import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { listUpdates } from "@/services/updates";
import { watchMemberSession } from "@/services/memberPreview";
import PageHead from "@/components/shell/PageHead";
import "@/components/access/updates.css";
export const Route = createFileRoute("/_authed/_app/updates")({
  head: () => ({ meta: [{ title: "Updates · Lotwise" }] }),
  component: Updates,
});
function Updates() {
  const { user } = Route.useRouteContext();
  const key = "lotwise.read." + user.id;
  const [seen, mark] = useState(() => {
    try {
      const markers = JSON.parse(localStorage.getItem(key));
      return new Set(Array.isArray(markers) ? markers : []);
    } catch {
      return new Set();
    }
  });
  const [group, filter] = useState("All");
  const [limit, more] = useState(20);
  const [notify, enable] = useState(false);
  const [note, notice] = useState("");
  const previous = useRef(null);
  const feed = useQuery({
    queryKey: ["updates", user.id],
    queryFn: ({ signal }) => listUpdates(user.id, signal),
    retry: false,
    refetchInterval: 120000,
    refetchOnWindowFocus: "always",
    gcTime: 0,
  });
  useEffect(() => watchMemberSession(() => location.reload()), []);
  const items = feed.data?.items;
  useEffect(() => {
    if (!items || feed.isError) return;
    const changed = previous.current && items.some((row) => !previous.current.has(row.marker));
    previous.current = new Set(items.map((row) => row.marker));
    if (!notify || !changed) return;
    navigator.serviceWorker
      .getRegistration()
      .then((reg) =>
        reg?.showNotification("Lotwise", {
          body: "There’s a new update in your account.",
          tag: "lotwise-updates",
          icon: "/icons/icon-192.png",
        }),
      )
      .catch(() => {
        enable(false);
        notice("Alerts unavailable. Check this page for updates.");
      });
  }, [items, notify, feed.isError]);
  const save = (rows) => {
    const next = new Set([...seen, ...rows.map((r) => r.marker)]);
    mark(next);
    try {
      localStorage.setItem(key, JSON.stringify([...next].slice(-1500)));
    } catch {
      notice("Read status will last only until you leave this page.");
    }
  };
  async function toggle() {
    if (notify) {
      enable(false);
      notice("Alerts off.");
      return;
    }
    try {
      if (
        (await Notification.requestPermission()) === "granted" &&
        (await navigator.serviceWorker.getRegistration())
      ) {
        enable(true);
        notice("Alerts on while this page is open and active.");
        return;
      }
    } catch {
      /* Stay in the in-app feed. */
    }
    notice("Alerts unavailable. Check your browser permissions or use this page.");
  }
  const filtered = (items ?? []).filter(
    (r) => group === "All" || (group === "Unread" ? !seen.has(r.marker) : group === r.type),
  );
  return (
    <div className="lw-account-tools lw-updates">
      <PageHead
        title="Updates"
        note="Current orders, shipping and sample decisions. Items needing attention come first."
      />
      <div className="lw-update-actions">
        <button disabled={feed.isFetching} onClick={() => feed.refetch()}>
          Refresh
        </button>
        {typeof Notification !== "undefined" && "serviceWorker" in navigator && (
          <button className="secondary" aria-pressed={notify} onClick={toggle}>
            {notify ? "Turn off alerts" : "Alert me on this page"}
          </button>
        )}
      </div>
      <p role="status">{note}</p>
      {feed.isError || feed.isPaused ? (
        <p role="alert">Can’t check for updates. Reconnect and refresh.</p>
      ) : !items ? (
        <p>Checking for updates…</p>
      ) : (
        <>
          <p>
            Checked {new Date(feed.data.checkedAt).toLocaleTimeString("en-AU")} ·{" "}
            {items.filter((r) => !seen.has(r.marker)).length} unread on this device
          </p>
          {feed.data.trackingUnavailable && <p role="alert">Shipment details are temporarily unavailable.</p>}
          <div className="lw-filter" role="group" aria-label="Filter updates">
            {["All", "Unread", "Samples", "Shipping", "Orders"].map((k) => (
              <button
                key={k}
                aria-pressed={group === k}
                onClick={() => {
                  filter(k);
                  more(20);
                }}
              >
                {k}
              </button>
            ))}
          </div>
          {filtered.length === 0 ? (
            <p>No updates here.</p>
          ) : (
            <>
              <button className="secondary" onClick={() => save(filtered)}>
                Mark all in this view as read
              </button>
              <ul>
                {filtered.slice(0, limit).map((r, i) => (
                  <li key={r.marker + i}>
                    <a href={r.path} onClick={() => save([r])}>
                      <span>
                        {r.type} · {r.number}
                      </span>
                      <strong>{r.label} →</strong>
                      {r.detail && <span>{r.detail}</span>}
                    </a>
                    <span>{!seen.has(r.marker) ? "Unread" : "Read"}</span>
                  </li>
                ))}
              </ul>
              {filtered.length > limit && <button onClick={() => more(limit + 20)}>Show more</button>}
            </>
          )}
        </>
      )}
    </div>
  );
}
