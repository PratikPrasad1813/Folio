/**
 * The web-search key kept on this computer.
 *
 * It is used when Folio AI writes a reply on this computer: for a local user (no account), and for someone signed in
 * who has switched on Folio AI on this computer. The key itself lives in the computer's own password store (see
 * device.ts), exactly like an AI key. Only which service it is for and its last four characters are kept in the local
 * database. Nothing is sent to Folio, and a search goes from this computer straight to the search service, carrying
 * only the words to search for.
 */
import { deleteLocalKv, getLocalKvJson, LOCAL_KV_KEYS, setLocalKvJson } from "@/lib/desktop/local-db";
import { AIRequestError } from "@/lib/folio-ai/errors";
import { checkSearchKey, cleanSearchKey, isSearchProviderId, SEARCH_PROVIDER_IDS, searchKeyProblem, searchStoreName, type SearchConfig, type SearchProviderId } from "@/lib/folio-ai/web-search";
import { deleteDeviceKey, deviceFetch, loadDeviceKey, saveDeviceKey, type KeyStorage } from "@/lib/desktop/local-api/device";

interface StoredSearchKey { provider: SearchProviderId; last4: string; storage: KeyStorage; updatedAt: string }

const FILE_NOTE = "This computer has no password store Folio can use, so your key is kept in a private file in Folio's data folder, readable only by you.";

async function readStored(): Promise<StoredSearchKey | null> {
  const stored = await getLocalKvJson<StoredSearchKey | null>(LOCAL_KV_KEYS.search, null);
  return stored && isSearchProviderId(stored.provider) && typeof stored.last4 === "string" ? stored : null;
}

/** What GET /api/ai/search-key answers: the same shape the server gives. */
export async function searchKeyStatus() {
  const stored = await readStored();
  return {
    vaultReady: true,
    vaultMessage: stored?.storage === "file" ? FILE_NOTE : null,
    saved: stored ? { provider: stored.provider, last4: stored.last4 } : null,
    onThisComputer: true,
  };
}

/** Tries the key with one real search from this computer, then keeps it in the password store. */
export async function saveSearchKey(body: Record<string, unknown>): Promise<void> {
  if (!isSearchProviderId(body.provider)) throw new AIRequestError("Choose Tavily or Brave Search first.", 400, "invalid_provider");
  const provider = body.provider;
  const key = cleanSearchKey(body.apiKey);
  const problem = searchKeyProblem(provider, key);
  if (problem) throw new AIRequestError(problem, 400, "invalid_search_key");
  await checkSearchKey({ provider, apiKey: key, fetch: deviceFetch });

  const before = await readStored();
  let storage: KeyStorage;
  try {
    storage = await saveDeviceKey(searchStoreName(provider), key);
  } catch (error) {
    throw new AIRequestError(error instanceof Error ? error.message : "Folio could not save your key on this computer.", 500, "key_not_saved");
  }
  await setLocalKvJson(LOCAL_KV_KEYS.search, { provider, last4: key.slice(-4), storage, updatedAt: new Date().toISOString() } satisfies StoredSearchKey);
  // A key for the other service is no longer wanted. If it cannot be removed now, "Delete my data" still takes it out.
  if (before && before.provider !== provider) {
    await deleteDeviceKey(searchStoreName(before.provider), before.storage === "keychain").catch(() => undefined);
  }
}

export async function removeSearchKey(): Promise<void> {
  const stored = await readStored();
  if (!stored) return;
  try {
    await deleteDeviceKey(searchStoreName(stored.provider), stored.storage === "keychain");
  } catch (error) {
    throw new AIRequestError(error instanceof Error ? error.message : "Folio could not remove your search key from this computer.", 500, "key_not_removed");
  }
  await deleteLocalKv(LOCAL_KV_KEYS.search);
}

/**
 * Removes the search key from the password store whichever service it was for, for "Delete my data".
 * Returns false when it could not be removed, so nothing is forgotten that is still on the computer.
 */
export async function removeAllSearchKeys(): Promise<boolean> {
  const stored = await readStored();
  let clean = true;
  for (const provider of SEARCH_PROVIDER_IDS) {
    try {
      await deleteDeviceKey(searchStoreName(provider), stored?.provider === provider && stored.storage === "keychain");
    } catch {
      clean = false;
    }
  }
  return clean;
}

/**
 * The key to search with on this computer, or null when none is saved or it cannot be opened: a search that cannot
 * run must never stop a reply, so the reply goes ahead without search.
 */
export async function loadLocalSearchConfig(): Promise<SearchConfig | null> {
  try {
    const stored = await readStored();
    if (!stored) return null;
    const secret = await loadDeviceKey(searchStoreName(stored.provider));
    return secret?.value ? { provider: stored.provider, apiKey: secret.value, fetch: deviceFetch } : null;
  } catch (error) {
    console.warn("[folio-ai] could not open the saved search key:", error instanceof Error ? error.message : error);
    return null;
  }
}
