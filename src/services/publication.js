import { getFreshAccessToken } from "@/lib/backend/client";

export async function publication(viewer, { proposal, command, signal } = {}) {
  const token = await getFreshAccessToken();
  const denied = (status) => Object.assign(new Error("Review unavailable"), { status });
  if (!token) throw denied(401);
  const res = await fetch(
    "/api/publication" + (proposal ? "?proposal=" + encodeURIComponent(proposal) : ""),
    {
      method: command ? "POST" : "GET",
      signal,
      redirect: "error",
      cache: "no-store",
      headers: {
        Authorization: "Bearer " + token,
        "X-Review-Session": viewer,
        "Content-Type": "application/json",
      },
      body: command ? JSON.stringify(command) : undefined,
    },
  );
  if (!res.ok) throw denied(res.status);
  const result = await res.json();
  if (result.viewer !== viewer) throw denied(403);
  return result.data;
}
