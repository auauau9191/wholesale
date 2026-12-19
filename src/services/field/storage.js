import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex } from "@noble/hashes/utils";
import { PART, MAX_FILE } from "../../field/model.js";

const opening = new Promise((resolve, reject) => {
  const req = indexedDB.open("lotwise-field-staging", 1);
  req.onupgradeneeded = () => {
    req.result.createObjectStore("drafts");
    req.result.createObjectStore("chunks");
  };
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

async function store(table, mode, run) {
  const db = await opening;
  return new Promise((resolve, reject) => {
    const tx = db.transaction(table, mode);
    const req = run(tx.objectStore(table));
    tx.oncomplete = () => resolve(req?.result);
    tx.onabort = () => reject(new Error("storage"));
  });
}
const prefix = (uid, id = "") =>
  IDBKeyRange.bound([uid, ...(id ? [id] : [])], [uid, ...(id ? [id] : []), []]);
export const listDrafts = (uid) => store("drafts", "readonly", (s) => s.getAll(prefix(uid)));
export const save = (uid, visit) => store("drafts", "readwrite", (s) => s.put(visit, [uid, visit.id]));
export const forget = (uid, id) => store("drafts", "readwrite", (s) => s.delete([uid, id]));
export const chunk = (uid, id, i) => store("chunks", "readonly", (s) => s.get([uid, id, i]));
export const clearFile = (uid, id) => store("chunks", "readwrite", (s) => s.delete(prefix(uid, id)));

export async function capture(uid, file, props, existing, progress) {
  if (!file.size || file.size > MAX_FILE) throw new Error("size");
  const space = await navigator.storage?.estimate?.();
  if (space?.quota && space.quota - space.usage < file.size + PART * 2) throw new Error("storage");
  const id = crypto.randomUUID();
  const hash = sha256.create();
  try {
    // Copy the bytes now. A File handle may be invalid after the Photos picker closes.
    for (let i = 0; i * PART < file.size; i++) {
      const bytes = await file.slice(i * PART, (i + 1) * PART).arrayBuffer();
      if (bytes.byteLength !== Math.min(PART, file.size - i * PART)) throw new Error("integrity");
      hash.update(new Uint8Array(bytes));
      await store("chunks", "readwrite", (s) => s.put(bytes, [uid, id, i]));
      progress(i + 1, Math.ceil(file.size / PART));
    }
    const digest = bytesToHex(hash.digest());
    if (existing.some((f) => f.digest === digest)) throw new Error("duplicate");
    return { id, name: file.name, digest, bytes: file.size, ...props };
  } catch (e) {
    await clearFile(uid, id);
    if (e.name === "NotReadableError") throw new Error("unreadable");
    throw e;
  }
}
