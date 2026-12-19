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
export async function login(email, password) {
  const res = await fetch("/api/config");
  if (!res.ok) throw new Error("setup");
  const { url, key } = await res.json();
  auth ||= createClient(url, key, { auth: { detectSessionInUrl: false } }).auth;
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
