import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/AuthContext";
import { requestData } from "@/services/requests";
import { watchMemberSession } from "@/services/memberPreview";
import "./help.css";

const topics = { deletion: "Account deletion", support: "Support", correction: "Data correction" };
const statuses = { open: "Received", review: "Under review", withdrawn: "Withdrawn", answered: "Answered" };
const active = (r) => ["open", "review"].includes(r.state);
function Card({ row, queue, busy, send }) {
  const [reply, setReply] = useState("");
  return (
    <section>
      <h3 className="text-xl font-semibold">
        {topics[row.topic]} · {statuses[row.state]}
      </h3>
      <p>
        {new Date(row.opened_at).toLocaleDateString("en-AU")} · Reference {row.id}
      </p>
      {queue && <p>{row.email}</p>}
      {row.body && <p>{row.body}</p>}
      {row.reply && (
        <p>
          <strong>Team response</strong> · {row.reply}
        </p>
      )}
      {active(row) && !queue && (
        <button className="secondary" disabled={busy} onClick={() => send({ op: "withdraw", id: row.id })}>
          Withdraw request
        </button>
      )}
      {queue && row.state === "open" && (
        <button disabled={busy} onClick={() => send({ op: "review", id: row.id })}>
          Start review
        </button>
      )}
      {queue && row.state === "review" && row.topic !== "deletion" && row.assigned && (
        <>
          <label>
            Response to the member
            <textarea value={reply} rows={3} maxLength={1000} onChange={(e) => setReply(e.target.value)} />
          </label>
          <button disabled={busy || !reply.trim()} onClick={() => send({ op: "answer", id: row.id, reply })}>
            Post response
          </button>
        </>
      )}
      {queue && row.state === "review" && row.topic === "deletion" && (
        <p>
          Verify identity and resolve outstanding obligations before processing this request through the
          approved removal procedure. This queue cannot erase data.
        </p>
      )}
    </section>
  );
}
export default function Requests({ deletion = false, queue = false }) {
  const { user, isLoadingAuth, authError } = useAuth();
  const [topic, setTopic] = useState("support");
  const [message, setMessage] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  useEffect(() => watchMemberSession(() => window.location.reload()), []);
  const mode = queue ? "queue" : "mine";
  const list = useQuery({
    queryKey: ["requests", user?.id, mode],
    enabled: Boolean(user),
    retry: false,
    gcTime: 0,
    refetchInterval: queue ? 60000 : false,
    queryFn: ({ signal }) => requestData(user.id, mode, signal),
    refetchOnMount: "always",
  });
  if (authError) return <p role="alert">We couldn't check your account. Reload and try again.</p>;
  if (isLoadingAuth) return <p>Checking your account…</p>;
  if (!user)
    return (
      <div className="lw-help-band">
        <h2>{deletion ? "Verify your account" : "Contact the team"}</h2>
        <p>
          Sign in here in your browser. You can do this even if you have removed the app or your membership
          has expired.
        </p>
        <a href={"/login?returnTo=" + (deletion ? "/delete-account" : "/support")}>Sign in to continue →</a>
        <p>
          <a href="/forgot-password">Recover access</a>
        </p>
      </div>
    );
  if (list.isError)
    return (
      <div role="alert">
        <p>We couldn’t load requests. Check again before submitting.</p>
        <button onClick={() => list.refetch()}>Try again</button>
      </div>
    );
  if (!list.data) return <p>Loading requests…</p>;
  const rows = list.data.filter((r) => queue || deletion === (r.topic === "deletion"));
  const open = rows.some((r) => active(r) && r.topic === (deletion ? "deletion" : topic));
  async function send(command) {
    if (busy) return;
    setBusy(true);
    setResult("");
    try {
      const row = await requestData(user.id, command);
      setResult(statuses[row.state] + " · Reference " + row.id);
      setMessage("");
      setConfirm(false);
      await list.refetch();
    } catch (error) {
      setResult(error.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="lw-account-tools">
      {!queue && (
        <section>
          <h2>{deletion ? "Request deletion" : "Contact the team"}</h2>
          <p>Signed in as {user.email}</p>
          {!deletion && (
            <label>
              What do you need?
              <select value={topic} onChange={(e) => setTopic(e.target.value)}>
                <option value="support">Support</option>
                <option value="correction">Correct my data</option>
              </select>
            </label>
          )}
          {open ? (
            <p>Your request is already on file. Check its status below.</p>
          ) : deletion ? (
            <>
              <label>
                <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} /> I
                want Lotwise to delete this account and its associated personal information.
              </label>
              <button
                disabled={busy || !confirm}
                onClick={() => send({ op: "delete-request", confirm: true })}
              >
                Request account deletion
              </button>
            </>
          ) : (
            <>
              <label>
                Message
                <textarea
                  value={message}
                  rows={4}
                  maxLength={1000}
                  onChange={(e) => setMessage(e.target.value)}
                />
              </label>
              <p>
                Leave out payment details, passwords and verification codes. Return to this page for replies.
              </p>
              <button
                disabled={busy || !message.trim()}
                onClick={() => send({ op: "ask", topic, body: message })}
              >
                Send request
              </button>
            </>
          )}
        </section>
      )}
      <p role="status">{result}</p>
      <h2>{queue ? "Open requests" : "Request history"}</h2>
      {queue && (
        <p role="status">
          {rows.filter((r) => r.state === "open").length} awaiting review ·{" "}
          {rows.filter((r) => r.state === "review").length} in review
          {rows.length === 200 ? " · Showing the oldest 200 requests" : ""}
        </p>
      )}
      <button className="secondary" disabled={busy || list.isFetching} onClick={() => list.refetch()}>
        Refresh
      </button>
      {!rows.length && <p>No requests to show.</p>}
      {rows.map((row) => (
        <Card key={row.id} row={row} queue={queue} send={send} busy={busy} />
      ))}
    </div>
  );
}
