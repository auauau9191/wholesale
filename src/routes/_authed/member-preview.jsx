import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { readMemberPreview, watchMemberSession } from "@/services/memberPreview";
import { useAuth } from "@/lib/AuthContext";
import { MemberDesk } from "@/components/member-preview/MemberDesk";
import "@/styles/member-preview.css";

export const Route = createFileRoute("/_authed/member-preview")({
  head: () => ({
    meta: [{ title: "Member preview · Lotwise" }, { name: "robots", content: "noindex,nofollow" }],
  }),
  validateSearch: (search) => ({
    view: ["product", "compare", "samples", "orders", "order", "account", "supplier", "saved"].includes(
      search.view,
    )
      ? search.view
      : "catalogue",
    id:
      ["product", "order", "supplier"].includes(search.view) && typeof search.id === "string"
        ? search.id
        : undefined,
  }),
  component: Preview,
});

function Preview() {
  const { user } = Route.useRouteContext();
  const search = Route.useSearch();
  return <Session key={user.id} viewer={user.id} search={search} />;
}

function Session({ viewer, search }) {
  const { user, logout } = useAuth();
  const [online, setOnline] = useState(() => navigator.onLine);
  const [changed, setChanged] = useState(false);
  useEffect(() => {
    const stop = watchMemberSession(() => setChanged(true));
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      stop();
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  const expired = changed || user?.id !== viewer;
  const result = useQuery({
    queryKey: ["member-preview", viewer],
    queryFn: ({ signal }) => readMemberPreview(viewer, signal),
    enabled: !expired && online,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: "always",
    refetchOnReconnect: "always",
  });
  const needsOrders = ["orders", "order", "account"].includes(search.view);
  const history = useQuery({
    queryKey: ["member-orders", viewer],
    queryFn: ({ signal }) => readMemberPreview(viewer, signal, "orders"),
    enabled: needsOrders && !expired && online,
    retry: false,
    gcTime: 0,
    staleTime: 0,
    refetchOnWindowFocus: "always",
    refetchOnReconnect: "always",
  });
  const status = result.error?.status ?? (needsOrders ? history.error?.status : null);
  const wrongProfile = needsOrders && history.data && result.data && history.data.demo !== result.data.demo;
  const message =
    expired || wrongProfile || status === 401
      ? "Your session changed. Sign in again to view this account."
      : !online
        ? "You’re offline. Reconnect to check the catalogue."
        : status === 403
          ? "This preview requires an active membership."
          : status === 404
            ? "The member preview is switched off."
            : result.isError
              ? "We couldn’t refresh your catalogue. Try again."
              : null;
  return (
    <div className="mp">
      {message || result.isPending ? (
        <main className="mp-notice">
          <h1>
            Lotwise <i>member preview</i>
          </h1>
          {message ? (
            <>
              <p role="alert">{message}</p>
              <button className="mp-ink" onClick={() => window.location.reload()}>
                Reload
              </button>
              <button onClick={logout}>Sign out</button>
            </>
          ) : (
            <>
              <p role="status">Loading your catalogue…</p>
              <div aria-hidden="true" className="mp-bars" />
            </>
          )}
        </main>
      ) : (
        <MemberDesk
          data={result.data}
          search={search}
          history={history}
          refreshing={result.isFetching || (needsOrders && history.isFetching)}
          refresh={() => {
            result.refetch();
            if (needsOrders) history.refetch();
          }}
          logout={logout}
        />
      )}
    </div>
  );
}
