import { getFreshAccessToken } from "@/lib/backend/client";
export async function listUpdates(viewer, signal) {
  const token = await getFreshAccessToken();
  if (!token) throw Error("Sign in again");
  const r = await fetch("/api/updates", {
    headers: { Authorization: "Bearer " + token },
    signal,
    cache: "no-store",
    redirect: "error",
  });
  if (!r.ok) throw Error("Refresh failed");
  const data = await r.json();
  if (data.viewer !== viewer) throw Error("Session changed");
  // Use opaque local read markers. Keep references, dates and messages out of device storage.
  const items = await Promise.all(
    data.items.map(async (row) => {
      const buf = new TextEncoder().encode(JSON.stringify([viewer, row]));
      const hash = await crypto.subtle.digest("SHA-256", buf);
      return {
        ...row,
        marker: Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, "0")).join(""),
      };
    }),
  );
  return { ...data, items };
}
export function findMyLabel(rows, code) {
  const clean = (v) => (typeof v === "string" ? v.trim().toUpperCase().replaceAll(" ", "") : "");
  const key = clean(code);
  if (!/^[A-Z0-9_-]{2,90}$/.test(key)) return null;
  const matches = rows.filter((r) =>
    [r.request_no, r.unit_id, r.tracking_number].some((v) => clean(v) === key),
  );
  return matches.length === 1 ? matches[0] : null;
}
