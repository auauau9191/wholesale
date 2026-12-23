import { getFreshAccessToken } from "@/lib/backend/client";
export async function requestData(viewer, command, signal) {
  const token = await getFreshAccessToken();
  if (!token) throw new Error("Sign in again to continue.");
  const read = typeof command === "string";
  const r = await fetch("/api/requests" + (command === "queue" ? "?queue" : ""), {
    method: read ? "GET" : "POST",
    redirect: "error",
    cache: "no-store",
    signal,
    headers: {
      Authorization: "Bearer " + token,
      ...(!read && { "Content-Type": "application/json", "X-Lotwise-Viewer": viewer }),
    },
    body: read ? undefined : JSON.stringify(command),
  });
  if (!r.ok)
    throw new Error(
      r.status === 409
        ? "Check your current request before trying again. Repeat requests are limited."
        : "The request service is unavailable. Try again later.",
    );
  const result = await r.json();
  if (result.viewer !== viewer) throw new Error("Your account changed. Reload this page.");
  return result.data;
}
