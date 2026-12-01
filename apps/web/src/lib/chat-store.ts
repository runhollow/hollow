"use client";
// Chat history lives only in this browser (IndexedDB). Nothing in this file talks to the server.
import type { Turn } from "./chat";

export type StoredChat = { id: string; title: string; model: string; turns: Turn[]; updatedAt: number };

const DB = "hollow-chat", STORE = "chats";
let dbp: Promise<IDBDatabase> | null = null;

const LEGACY_DBS = ["static-chat", "veil-chat"]; // the names before the renames, newest first

function open() {
  return (dbp ??= new Promise<IDBDatabase>((res, rej) => {
    const r = indexedDB.open(DB, 1);
    let created = false;
    r.onupgradeneeded = () => { created = true; r.result.createObjectStore(STORE, { keyPath: "id" }); };
    r.onsuccess = () => (created ? LEGACY_DBS.reduce((p, n) => p.then(() => copyLegacy(r.result, n)), Promise.resolve()).catch(() => {}).then(() => res(r.result)) : res(r.result));
    r.onerror = () => rej(r.error);
  }));
}

/** First open of the new database: bring over the chats saved under the old name, if there are any. */
function copyLegacy(db: IDBDatabase, LEGACY_DB: string) {
  return new Promise<void>((done) => {
    const r = indexedDB.open(LEGACY_DB);
    r.onupgradeneeded = () => { r.transaction?.abort(); }; // it didn't exist: don't create it
    r.onerror = () => { indexedDB.deleteDatabase(LEGACY_DB); done(); };
    r.onsuccess = () => {
      const old = r.result;
      if (!old.objectStoreNames.contains(STORE)) { old.close(); return done(); }
      const get = old.transaction(STORE, "readonly").objectStore(STORE).getAll();
      get.onerror = () => { old.close(); done(); };
      get.onsuccess = () => {
        const rows = get.result as StoredChat[];
        old.close();
        if (!rows.length) return done();
        const tx = db.transaction(STORE, "readwrite");
        for (const c of rows) tx.objectStore(STORE).put(c);
        tx.oncomplete = () => done();
        tx.onerror = () => done();
      };
    };
  });
}

async function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await open();
  return new Promise((res, rej) => {
    const q = f(db.transaction(STORE, mode).objectStore(STORE));
    q.onsuccess = () => res(q.result as T);
    q.onerror = () => rej(q.error);
  });
}

export const listChats = async () => (await run<StoredChat[]>("readonly", (s) => s.getAll())).sort((a, b) => b.updatedAt - a.updatedAt);
export const saveChat = (c: StoredChat) => run<IDBValidKey>("readwrite", (s) => s.put(c));
export const deleteChat = (id: string) => run<undefined>("readwrite", (s) => s.delete(id));
export const clearChats = () => run<undefined>("readwrite", (s) => s.clear());

export const newChatId = () => crypto.randomUUID();
export const titleOf = (text: string) => { const t = text.replace(/\s+/g, " ").trim(); return t.length > 48 ? `${t.slice(0, 47)}…` : t || "New chat"; };
