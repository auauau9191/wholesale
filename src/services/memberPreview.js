import { AUTH_STORAGE_KEY, getFreshAccessToken } from "@/lib/backend/client";

// Supabase stores the current session across tabs. Re-enter through the
// authenticated layout on a sign-out, token replacement or bfcache restore.
export function watchMemberSession(reset) {
  const storage = (event) => {
    if (event.key === null || event.key === AUTH_STORAGE_KEY) reset();
  };
  const show = (event) => {
    if (event.persisted) reset();
  };
  window.addEventListener("storage", storage);
  window.addEventListener("pageshow", show);
  return () => {
    window.removeEventListener("storage", storage);
    window.removeEventListener("pageshow", show);
  };
}

export async function readMemberPreview(viewer, signal, section = "catalogue") {
  const token = await getFreshAccessToken();
  const denied = (status) => Object.assign(new Error("Preview unavailable"), { status });
  if (!token) throw denied(401);
  const path = section === "orders" ? "/api/member-preview?section=orders" : "/api/member-preview";
  const response = await fetch(path, {
    signal,
    cache: "no-store",
    redirect: "error",
    headers: { Authorization: "Bearer " + token },
  });
  if (!response.ok) throw denied(response.status);
  const result = await response.json();
  if (result.viewer !== viewer) throw denied(401);
  return result;
}
