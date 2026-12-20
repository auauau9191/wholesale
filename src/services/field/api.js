import { createClient } from "@supabase/supabase-js";
import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex } from "@noble/hashes/utils";
import { PART } from "../../field/model.js";
import { chunk } from "./storage.js";

let auth;
const json = (body) => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});
const cacheKey = "field-identity";
export const offlineUser = () => JSON.parse(localStorage.getItem(cacheKey) || "null");
// Keep the invited session separate from any previous operator until setup succeeds.
// Supabase consumes the ticket on verification. Reuse this in-memory session if
// setting the password needs a retry, without ever persisting the ticket.
let setup;
async function activate(url, key, ticket, password) {
  if (!setup || setup.ticket !== ticket) {
    const client = createClient(url, key, {
      auth: {
        storageKey: "field-invite",
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    }).auth;
    const { data, error } = await client.verifyOtp({ token_hash: ticket, type: "invite" });
    if (error && (!error.status || error.status >= 500)) throw new Error("retry");
    if (error || !data.session || !data.user?.email) throw new Error("invite");
    setup = { ticket, client, email: data.user.email };
  }
  const { error } = await setup.client.updateUser({ password });
  if (error) {
    if (error.status === 401 || error.status === 403) throw new Error("invite");
    throw new Error(error.status === 422 ? "password" : "retry");
  }
  const email = setup.email;
  setup = null;
  return email;
}
export async function login(email, password, ticket) {
  const res = await fetch("/api/config");
  if (!res.ok) throw new Error("setup");
  const { url, key } = await res.json();
  auth ||= createClient(url, key, { auth: { detectSessionInUrl: false } }).auth;
  if (ticket) email = await activate(url, key, ticket, password);
  if (email) {
    const { error } = await auth.signInWithPassword({ email, password });
    if (error) throw new Error("session");
  }
  const data = await list();
  localStorage.setItem(cacheKey, JSON.stringify(data.staff));
  return data;
}
export async function logout() {
  localStorage.removeItem(cacheKey);
  if (auth) await auth.signOut({ scope: "local" });
  location.reload();
}

async function request(path, init, binary = false) {
  if (!auth) throw new Error("session");
  const token = (await auth.getSession()).data.session?.access_token;
  if (!token) throw new Error("session");
  const res = await fetch("/api/" + path, {
    ...init,
    headers: {
      ...init?.headers,
      authorization: "Bearer " + token,
    },
    signal: AbortSignal.timeout(120000),
  });
  if (!res.ok) throw new Error((await res.json()).error || "retry");
  return binary ? res.arrayBuffer() : res.json();
}

export const list = () => request("visits");
export const expansionPage = (params) => request("expansion?" + new URLSearchParams(params));
export const expansionAction = (payload) => request("expansion", json(payload));
export const pilotAudit = (ref) => request("pilot/audit/" + encodeURIComponent(ref));
export const pilotBoard = () => request("pilot");
export const recordPilot = (payload) => request("pilot", json(payload));
export const stockLabels = (input) => request("warehouse/labels", json(input));
export const stockBoard = () => request("warehouse");
export const estimateBatch = (payload) => request("warehouse/estimate", json(payload));
export const stockAction = (data, requestId) => request("warehouse", json({ data, requestId }));
export async function sync(uid, visit, progress) {
  if (!auth) await login();
  if ((await auth.getSession()).data.session?.user?.id !== uid) throw new Error("session");
  const { id, version, body, pending } = visit;
  const edit = ["save", "submit"].includes(pending.action);
  if (edit) {
    for (const file of body.files) {
      if (!visit.local?.includes(file.id)) continue;
      const count = Math.ceil(file.bytes / PART);
      let { next } = await request("files", json({ id: file.id, digest: file.digest, bytes: file.bytes }));
      while (next < count) {
        const bytes = await chunk(uid, file.id, next);
        if (!bytes) throw new Error("storage");
        progress(file.name, next, count);
        const hash = bytesToHex(sha256(new Uint8Array(bytes)));
        const step = await request("files/" + file.id + "/" + next, {
          method: "PUT",
          body: bytes,
          headers: { "x-part-sha": hash },
        });
        next = step.next;
      }
      progress(file.name, count, count);
    }
  }
  return request("visits/" + id, json({ ...pending, version, body: edit ? body : undefined }));
}

export async function verify(file, progress) {
  const hash = sha256.create();
  const parts = [];
  const count = Math.ceil(file.bytes / PART);
  for (let i = 0; i < count; i++) {
    const bytes = await request("files/" + file.id + "/" + i, undefined, true);
    hash.update(new Uint8Array(bytes));
    parts.push(new Blob([bytes]));
    progress(file.name, i + 1, count);
  }
  const blob = new Blob(parts, { type: "application/octet-stream" });
  if (file.bytes !== blob.size || file.digest !== bytesToHex(hash.digest())) throw new Error("integrity");
  return URL.createObjectURL(blob);
}
