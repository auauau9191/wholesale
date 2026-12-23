import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchMySamples } from "@/services/sampleService";
import { watchMemberSession } from "@/services/memberPreview";
import { findMyLabel } from "@/services/updates";
import PageHead from "@/components/shell/PageHead";
export const Route = createFileRoute("/_authed/_app/scan")({
  head: () => ({ meta: [{ title: "Scan a label · Lotwise" }] }),
  component: Scan,
});
function Scan() {
  const { user } = Route.useRouteContext();
  const [code, change] = useState("");
  const [lookup, search] = useState("");
  const [error, problem] = useState("");
  const [busy, setBusy] = useState(false);
  const samples = useQuery({
    queryKey: ["label-history", user.id],
    queryFn: fetchMySamples,
    retry: false,
    gcTime: 0,
  });
  useEffect(() => watchMemberSession(() => location.reload()), []);
  async function read(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBusy(true);
    problem("");
    change("");
    search("");
    let url;
    try {
      if (!file.type.startsWith("image/") || file.size > 16 * 1024 * 1024) throw Error();
      const image = new Image();
      url = URL.createObjectURL(file);
      image.src = url;
      await image.decode();
      const { decode } = await import("@/warehouse/readBarcode");
      const value = decode(image);
      if (!value) throw Error();
      change(value);
      search(value);
    } catch {
      problem("Couldn’t read that label. Try a clear photo under 16 MB or type the code.");
    } finally {
      if (url) URL.revokeObjectURL(url);
      setBusy(false);
    }
  }
  const rows = samples.data ? [samples.data.current, ...samples.data.history].filter(Boolean) : [];
  const hit = findMyLabel(rows, lookup);
  return (
    <div className="lw-account-tools lw-help-content">
      <PageHead
        title="Scan a label"
        note="Match a request, unit or tracking code against your last 50 sample requests. This is a read-only check."
      />
      <section>
        <h2>Use a photo</h2>
        <p>Choose a clear photo of the entire Code 128 barcode. Your photo stays on this device.</p>
        <label>
          Label photo
          <input
            disabled={busy}
            type="file"
            accept="image/*"
            onChange={read}
            className="block mt-3 max-w-full min-h-12"
          />
        </label>
        {error && <p role="alert">{error}</p>}
      </section>
      <section>
        <h2>Enter the code</h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            search(code.trim());
          }}
        >
          <label>
            Sample reference
            <input
              disabled={busy}
              className="block w-full max-w-lg min-h-12 bg-white border p-3 mt-2"
              maxLength={100}
              autoComplete="off"
              value={code}
              onChange={(e) => {
                change(e.target.value);
                search("");
                problem("");
              }}
            />
          </label>
          <button disabled={!code.trim() || busy}>Find my sample</button>
        </form>
        <div role="status">
          {busy ? (
            "Reading photo…"
          ) : samples.isError || samples.isPaused ? (
            <p>Can’t check your history. Reconnect and refresh.</p>
          ) : !lookup ? null : !samples.data ? (
            <p>Loading…</p>
          ) : hit ? (
            <p>
              {hit.request_no} · {hit.product_name} · <a href="/samples">View my samples →</a>
            </p>
          ) : (
            <p>No unique match in your recent samples. Check the reference printed on the dispatch label.</p>
          )}
        </div>
      </section>
    </div>
  );
}
