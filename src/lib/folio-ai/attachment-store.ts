"use client";

/**
 * A copy of attached files, kept only on this device so that follow-up questions
 * can still send them. Folio never stores them. Browsers may refuse or clear this
 * storage (private windows, cleared site data); everything here then quietly does
 * nothing, and the person attaches the file again.
 */
import type { Attachment } from "@/lib/folio-ai/attachments";
import { isLocalMode } from "@/lib/desktop/local-mode";

/**
 * A "Folio local user" and a signed-in account on the same computer keep their copies apart. Signing out of an
 * account must never remove a local user's copies, and deleting local data must not touch an account's.
 */
const databaseName = () => (isLocalMode() ? "folio-ai-files-local" : "folio-ai-files");
const STORE = "messages";
const KEEP = 30;

interface Entry { id: string; at: number; files: Attachment[] }

function open(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise(resolve => {
    try {
      const request = indexedDB.open(databaseName(), 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "id" });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore, done: (value: T) => void) => void, fallback: T): Promise<T> {
  const database = await open();
  if (!database) return fallback;
  return new Promise(resolve => {
    let result = fallback;
    try {
      const transaction = database.transaction(STORE, mode);
      transaction.oncomplete = () => { database.close(); resolve(result); };
      transaction.onerror = transaction.onabort = () => { database.close(); resolve(fallback); };
      work(transaction.objectStore(STORE), value => { result = value; });
    } catch {
      database.close();
      resolve(fallback);
    }
  });
}

export async function rememberFiles(messageId: string, files: Attachment[]): Promise<void> {
  if (!files.length) return;
  await run<void>("readwrite", store => {
    store.put({ id: messageId, at: Date.now(), files } satisfies Entry);
    const all = store.getAll();
    all.onsuccess = () => {
      const entries = (all.result as Entry[]).sort((a, b) => b.at - a.at);
      for (const old of entries.slice(KEEP)) store.delete(old.id);
    };
  }, undefined);
}

/** The files of these messages that this device still has. */
export async function recallFiles(messageIds: string[]): Promise<Map<string, Attachment[]>> {
  if (!messageIds.length) return new Map();
  return run("readonly", (store, done: (value: Map<string, Attachment[]>) => void) => {
    const found = new Map<string, Attachment[]>();
    done(found);
    for (const id of messageIds) {
      const request = store.get(id);
      request.onsuccess = () => {
        const entry = request.result as Entry | undefined;
        if (entry) found.set(id, entry.files);
      };
    }
  }, new Map<string, Attachment[]>());
}

/**
 * Signing out (or deleting local data) removes them. True when nothing is left: also when this device keeps
 * no such storage at all, since then nothing could have been saved.
 */
export async function forgetAllFiles(): Promise<boolean> {
  const opened = await open();
  if (!opened) return true;
  return new Promise(resolve => {
    try {
      const transaction = opened.transaction(STORE, "readwrite");
      transaction.oncomplete = () => { opened.close(); resolve(true); };
      transaction.onerror = transaction.onabort = () => { opened.close(); resolve(false); };
      transaction.objectStore(STORE).clear();
    } catch {
      opened.close();
      resolve(false);
    }
  });
}
