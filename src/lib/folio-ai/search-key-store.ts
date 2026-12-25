/**
 * The person's own web-search key (server side only), for people using Folio AI through their account.
 *
 * It lives in the same sealed table as the AI keys (`folio_ai_keys`), as a row named `search-tavily` or `search-brave`
 * that is never "active", so no migration is needed and the AI key screens never see it. It is sealed exactly like an
 * AI key and bound to the account and the name, and only its last four characters are ever shown again. A person has
 * at most one search key: saving another provider's key replaces it.
 */
import { and, eq, like, sql } from "drizzle-orm";
import { db } from "@/db";
import { ensureSchema } from "@/db/migrate";
import { folioAiKeys } from "@/db/schema";
import { AIRequestError } from "@/lib/folio-ai/errors";
import { cleanSearchKey, isSearchProviderId, searchKeyProblem, searchStoreName, type SearchConfig, type SearchProviderId } from "@/lib/folio-ai/web-search";
import { openSecret, sealSecret, vaultStatus } from "@/lib/secret-vault";

export interface SearchKeyStatus {
  vaultReady: boolean;
  vaultMessage: string | null;
  saved: { provider: SearchProviderId; last4: string } | null;
}

// The same lock the AI key screens take, so two changes by one person never run together.
const LOCK_SALT = 71_077;
const SEARCH_ROWS = "search-%";

const contextFor = (userId: string, provider: SearchProviderId) => `${userId}:${searchStoreName(provider)}`;

function providerOf(row: { provider: string }): SearchProviderId | null {
  const name = row.provider.startsWith("search-") ? row.provider.slice("search-".length) : "";
  return isSearchProviderId(name) ? name : null;
}

export async function getSearchKeyStatus(userId: string): Promise<SearchKeyStatus> {
  const vault = vaultStatus();
  if (!vault.ready) return { vaultReady: false, vaultMessage: vault.message, saved: null };
  await ensureSchema();
  const rows = await db.select().from(folioAiKeys).where(and(eq(folioAiKeys.userId, userId), like(folioAiKeys.provider, SEARCH_ROWS)));
  // A search provider this version does not know (saved by a newer Folio) is left alone and not shown.
  const row = rows.filter(item => providerOf(item)).sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())[0];
  const provider = row ? providerOf(row) : null;
  return { vaultReady: true, vaultMessage: null, saved: row && provider ? { provider, last4: row.last4 } : null };
}

/** Saves a new search key, replacing any other search key the person had. */
export async function saveSearchKey(userId: string, provider: SearchProviderId, apiKey: string): Promise<void> {
  const vault = vaultStatus();
  if (!vault.ready) throw new AIRequestError(vault.message, 503, "vault_unavailable");
  await ensureSchema();
  const key = cleanSearchKey(apiKey);
  const problem = searchKeyProblem(provider, key);
  if (problem) throw new AIRequestError(problem, 400, "invalid_search_key");
  const name = searchStoreName(provider);
  const values = { secretEnc: sealSecret(key, contextFor(userId, provider)), last4: key.slice(-4), model: "", active: false, updatedAt: new Date() };
  await db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${userId}, ${LOCK_SALT}))`);
    await tx.delete(folioAiKeys).where(and(eq(folioAiKeys.userId, userId), like(folioAiKeys.provider, SEARCH_ROWS), sql`${folioAiKeys.provider} <> ${name}`));
    await tx.insert(folioAiKeys).values({ userId, provider: name, ...values }).onConflictDoUpdate({ target: [folioAiKeys.userId, folioAiKeys.provider], set: values });
  });
}

export async function deleteSearchKey(userId: string): Promise<void> {
  await ensureSchema();
  await db.delete(folioAiKeys).where(and(eq(folioAiKeys.userId, userId), like(folioAiKeys.provider, SEARCH_ROWS)));
}

/**
 * The search key, opened for the moment a search is made. Returns null when none is saved or it cannot be read: a
 * search that cannot run must never stop a chat reply, so the reply simply goes ahead without search.
 */
export async function loadSearchConfig(userId: string): Promise<SearchConfig | null> {
  if (!vaultStatus().ready) return null;
  try {
    await ensureSchema();
    const rows = await db.select().from(folioAiKeys).where(and(eq(folioAiKeys.userId, userId), like(folioAiKeys.provider, SEARCH_ROWS)));
    const row = rows.filter(item => providerOf(item)).sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())[0];
    const provider = row ? providerOf(row) : null;
    if (!row || !provider) return null;
    const opened = openSecret(row.secretEnc, contextFor(userId, provider));
    if (!opened) {
      console.warn("[folio-ai] a saved search key could not be read, so this reply goes ahead without web search");
      return null;
    }
    return { provider, apiKey: opened.value };
  } catch (error) {
    console.warn("[folio-ai] could not load the search key:", error instanceof Error ? error.message : error);
    return null;
  }
}
