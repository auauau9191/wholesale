import { createFileRoute } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { ClipboardList, History, RefreshCw, Layers, ArrowLeft } from "lucide-react";
import { publication } from "@/services/publication";
import { watchMemberSession } from "@/services/memberPreview";
import { useAuth } from "@/lib/AuthContext";
import "@/styles/publication.css";

export const Route = createFileRoute("/_authed/publication")({
  head: () => ({
    meta: [{ title: "Catalogue review · Lotwise" }, { name: "robots", content: "noindex,nofollow" }],
  }),
  component: Publication,
});

const actions = { approve: "Approved", return: "Returned", withdraw: "Withdrawn" };
const blocks = {
  own: "Another publisher must review your proposal.",
  stale: "The catalogue has changed. Return this proposal for a fresh selection.",
  decided: "This proposal has already been decided.",
  changed: "The evidence has changed. Check the signed revisions again.",
  access: "The author no longer has review access.",
  ineligible: "Some products no longer qualify for publication.",
  "not-independent": "A publisher who did not work on these visits must approve this selection.",
};
const date = (value) =>
  new Date(value).toLocaleString("en-AU", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }) +
  " UTC";

function Publication() {
  const { user } = Route.useRouteContext();
  return <Session viewer={user.id} key={user.id} />;
}

function Session({ viewer }) {
  const { user } = useAuth();
  const [expired, expire] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const stop = watchMemberSession(() => expire(true));
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      stop();
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return (
    <main className="review-desk">
      <header>
        <strong>Lotwise</strong>
        <span>Staff · Local rehearsal</span>
      </header>
      <section aria-label="Publication workspace">
        <h1>Catalogue review</h1>
        {expired || user?.id !== viewer ? (
          <p role="alert">Session changed. Reload to verify access.</p>
        ) : !online ? (
          <p role="alert">Offline. Reconnect to check the latest catalogue.</p>
        ) : (
          <Workspace viewer={viewer} />
        )}
      </section>
    </main>
  );
}

function Loading() {
  return (
    <div role="status" className="rd-load">
      Checking the catalogue…
      <div />
      <div />
      <div />
    </div>
  );
}

function Workspace({ viewer }) {
  const [tab, setTab] = useState("Queue");
  const [proposal, select] = useState(null);
  const [notice, say] = useState("");
  const [sending, send] = useState(false);
  const [uncertain, retry] = useState(null);
  const [revision, bump] = useState(0);
  const [revoked, revoke] = useState(false);
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ["review", viewer, revision, proposal],
    queryFn: async ({ signal }) => {
      const state = await publication(viewer, { signal });
      if (proposal) {
        const detail = await publication(viewer, { proposal, signal });
        if (detail.generation !== state.generation) throw new Error("Catalogue changed");
        return { ...state, detail };
      }
      return state;
    },
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  function go(next = "Queue", id = null) {
    select(id);
    setTab(next);
    say("");
    bump((n) => n + 1);
  }
  async function save(command) {
    if (sending) return;
    send(true);
    say("");
    try {
      await publication(viewer, { command });
      retry(null);
      go();
      say(
        command.action
          ? actions[command.action] + " in the local rehearsal."
          : "Proposal sent for independent review.",
      );
    } catch (e) {
      if ([401, 403].includes(e.status)) revoke(true);
      else if ([400, 409, 413].includes(e.status)) {
        retry(null);
        go();
        say("The request was blocked. Check the updated selection and permissions.");
      } else retry(command);
    } finally {
      send(false);
    }
  }
  if (revoked || [401, 403, 404].includes(error?.status))
    return <p role="alert">Staff review is unavailable for this account.</p>;
  if (uncertain)
    return (
      <div role="alert">
        <p>Confirmation was interrupted. Retry the same request safely or check the queue.</p>
        <div className="rd-line">
          <button disabled={sending} onClick={() => save(uncertain)}>
            Retry request
          </button>
          <button
            disabled={sending}
            onClick={() => {
              retry(null);
              go();
            }}
          >
            Check queue
          </button>
        </div>
      </div>
    );
  if (error)
    return (
      <div role="alert">
        <p>Could not load the latest catalogue.</p>
        <button onClick={() => refetch()}>Try again</button>{" "}
        <button onClick={() => go()}>Back to queue</button>
      </div>
    );
  if (!data || isFetching) return <Loading />;
  const hidden = data.current.filter((p) => p.hidden);
  return (
    <fieldset disabled={sending}>
      <div className="rd-line rd-between rd-top">
        <p>
          {data.active
            ? data.current.length -
              hidden.length +
              " of " +
              data.current.length +
              " approved products visible"
            : "No active catalogue"}{" "}
          · Version {data.generation}
        </p>
        {proposal ? (
          <button onClick={() => go()}>
            <ArrowLeft size={16} aria-hidden />
            Back to queue
          </button>
        ) : (
          <button onClick={() => go()}>
            <RefreshCw size={16} aria-hidden />
            Refresh
          </button>
        )}
      </div>
      {notice && (
        <p role="status" className="rd-note">
          {notice}
        </p>
      )}
      {!data.publishers && (
        <p role="alert" className="rd-warn">
          No other active publisher is assigned. Independent approval may be blocked.
        </p>
      )}
      {hidden.length > 0 && (
        <details className="rd-warn">
          <summary>
            {hidden.length} approved {hidden.length === 1 ? "product" : "products"} hidden
          </summary>
          Check eligibility, evidence and publisher access for {hidden.map((p) => p.spec).join(", ")}.
        </details>
      )}
      {proposal ? (
        <>
          <Decision key={proposal} state={data} save={save} />
        </>
      ) : (
        <>
          <nav aria-label="Review tools">
            {[
              ["Queue", ClipboardList],
              ["Prepare", Layers],
              ["History", History],
            ].map(([label, Icon]) => (
              <button key={label} aria-pressed={tab === label} onClick={() => setTab(label)}>
                <Icon size={17} aria-hidden />
                {label}
              </button>
            ))}
          </nav>
          {tab === "Queue" ? (
            <>
              <div className="rd-line rd-between">
                <h2>Awaiting review ({data.pending[0]?.total ?? 0})</h2>
                {data.active && (
                  <button onClick={() => go("Queue", data.active)}>Review active version</button>
                )}
              </div>
              {!data.pending.length && <p>No proposals are waiting. Choose Prepare to start a selection.</p>}
              {data.pending.length === 100 && (
                <p>Showing up to 100 proposals, with current versions first.</p>
              )}
              <ul>
                {data.pending.map((p) => (
                  <li key={p.id} className="rd-line rd-between">
                    <div>
                      <strong>
                        {p.products} {p.products === 1 ? "product" : "products"} ·{" "}
                        {p.own ? "Your proposal" : (p.author ?? "Inactive author")}
                      </strong>
                      <small>
                        {date(p.created_at)} · {p.id.slice(0, 8)}
                      </small>
                    </div>
                    <div className="rd-line">
                      {p.stale && <span className="rd-warn">Outdated</span>}
                      <button onClick={() => go("Queue", p.id)}>Inspect</button>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          ) : tab === "Prepare" ? (
            <Preparation state={data} save={save} />
          ) : (
            <>
              <h2>Recent decisions</h2>
              {!data.history.length && <p>There are no decisions yet.</p>}
              <ul>
                {data.history.map((e) => (
                  <li key={e.seq}>
                    <strong>
                      {actions[e.action]} · {e.reviewer ?? "Inactive publisher"}
                    </strong>
                    <small>
                      {date(e.recorded_at)} · {e.proposal.slice(0, 8)} · {e.products} selected
                    </small>
                    <p>{e.reason}</p>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </fieldset>
  );
}

function Products({ items, selected, choose }) {
  const [query, search] = useState("");
  const [page, turn] = useState(0);
  const filtered = items.filter((p) =>
    [p.name, p.spec, p.category, p.id, p.supplier, p.colour]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const rows = filtered.slice(page * 10, page * 10 + 10);
  return (
    <>
      <label>
        Search products
        <input
          type="search"
          placeholder="Product, code or colour"
          value={query}
          onChange={(e) => {
            search(e.target.value);
            turn(0);
          }}
        />
      </label>
      {rows.length === 0 ? (
        <p>No matching products.</p>
      ) : (
        <>
          <ul>
            {rows.map((p) => {
              const content = (
                <span>
                  <strong>{p.name.endsWith(" · " + p.spec) ? p.name : p.name + " · " + p.spec}</strong>
                  {p.delta && <b> · {p.delta}</b>}
                  <small>
                    {p.supplier} / {p.id} · {p.category} · {p.colour} · {p.revision}
                  </small>
                  <small>
                    Signed {p.signed} · Visited {p.visit} · MOQ {p.moq ?? "unknown"} · Lead time{" "}
                    {p.days ? p.days + " days" : "unknown"}
                  </small>
                </span>
              );
              return (
                <li key={p.spec}>
                  {choose ? (
                    <label className="rd-check">
                      <input type="checkbox" checked={selected.has(p.spec)} onChange={() => choose(p.spec)} />
                      {content}
                    </label>
                  ) : (
                    content
                  )}
                </li>
              );
            })}
          </ul>
          <div className="rd-line rd-between">
            <button disabled={!page} onClick={() => turn(page - 1)}>
              Previous
            </button>
            <span>
              {page * 10 + 1}–{page * 10 + rows.length} of {filtered.length}
            </span>
            <button disabled={page * 10 + 10 >= filtered.length} onClick={() => turn(page + 1)}>
              Next
            </button>
          </div>
        </>
      )}
    </>
  );
}

function Preparation({ state, save }) {
  const [selected, set] = useState(() => new Set());
  if (state.overflow)
    return (
      <p role="alert">
        More than 2,000 eligible products. Narrow the source selection before preparing a release.
      </p>
    );
  if (!state.products.length) return <p>No eligible signed products.</p>;
  const removals = state.current.filter((p) => !selected.has(p.spec));
  const choose = (spec) => {
    const next = new Set(selected);
    if (next.has(spec)) next.delete(spec);
    else next.add(spec);
    set(next);
  };
  const selections = state.products
    .filter((p) => selected.has(p.spec))
    .map(({ spec, colour }) => ({ spec, colour }));
  return (
    <>
      <h2>Prepare a complete catalogue</h2>
      <p>
        Tick each product to confirm its colour. The approved selection will replace the entire catalogue.
      </p>
      <div className="rd-line rd-between">
        <strong>
          {selected.size} selected · {removals.length} omitted
        </strong>
        <button
          className="rd-primary"
          disabled={!selected.size}
          onClick={() => save({ id: crypto.randomUUID(), base: state.generation, selections })}
        >
          Submit for review
        </button>
      </div>
      {!!removals.length && (
        <details>
          <summary>Check omitted products</summary>
          {removals.map((p) => p.spec).join(", ")}
        </details>
      )}
      <Products items={state.products} selected={selected} choose={choose} />
    </>
  );
}

function Decision({ state, save }) {
  const { detail: d } = state;
  const [reason, explain] = useState("");
  const [confirm, set] = useState(false);
  const active = state.active === d.id;
  const decide = (action) =>
    save({ request: crypto.randomUUID(), proposal: d.id, action, reason: reason.trim() });
  const disabled = reason.trim().length < 2 || !confirm;
  const changes = d.items.map((p) => ({
    ...p,
    delta: d.adds.includes(p.id) ? "Added" : d.changes.includes(p.id) ? "Changed" : null,
  }));
  return (
    <>
      <h2>
        {active ? "Active catalogue" : "Proposed catalogue"} · {d.id.slice(0, 8)}
      </h2>
      <p>
        {d.products} selected · {d.suppliers} suppliers · {d.categories} categories
      </p>
      {!active && (
        <p>
          <strong>
            +{d.adds.length} added · {d.changes.length} changed · −{d.removes.length} removed
          </strong>
        </p>
      )}
      {!!d.removes.length && (
        <details className="rd-warn">
          <summary>Check removals</summary>
          {d.removes.join(", ")}
        </details>
      )}
      {!active && d.block && <p className="rd-warn">{blocks[d.block]}</p>}
      <Products items={changes} />
      {state.publisher && (active || d.canReturn) && (
        <>
          <h2>Record a decision</h2>
          <label>
            Reason
            <textarea value={reason} maxLength={240} onChange={(e) => explain(e.target.value)} />
          </label>
          <label className="rd-check">
            <input type="checkbox" checked={confirm} onChange={(e) => set(e.target.checked)} />
            {active
              ? "I understand withdrawal hides the entire catalogue."
              : "I checked this selection and all removals."}
          </label>
          <div className="rd-line">
            {active ? (
              <button disabled={disabled} onClick={() => decide("withdraw")}>
                Withdraw catalogue
              </button>
            ) : (
              <>
                <button disabled={disabled} onClick={() => decide("return")}>
                  Return proposal
                </button>
                {!d.block && (
                  <button disabled={disabled} className="rd-primary" onClick={() => decide("approve")}>
                    Approve catalogue
                  </button>
                )}
              </>
            )}
          </div>
        </>
      )}
    </>
  );
}
