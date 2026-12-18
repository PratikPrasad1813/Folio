/** A local user's Folio AI assistant settings (its name, how it presents itself and its style), kept on this computer. */
import { getLocalKvJson, LOCAL_KV_KEYS, setLocalKvJson } from "@/lib/desktop/local-db";
import { DEFAULT_AI_PREFERENCES, sanitizePreferences } from "@/lib/folio-ai/preferences-shared";
import { AIRequestError } from "@/lib/folio-ai/errors";
import type { AIPreferences } from "@/lib/folio-ai/types";

interface Stored { preferences: Partial<AIPreferences> }

export async function readAIPreferences(): Promise<AIPreferences> {
  const stored = await getLocalKvJson<Stored | null>(LOCAL_KV_KEYS.aiPreferences, null);
  return { ...DEFAULT_AI_PREFERENCES, ...(stored?.preferences ?? {}) };
}

/** The answer of GET /api/ai/preferences: the settings, and whether the person ever chose any. */
export async function preferencesAnswer(): Promise<{ preferences: AIPreferences; initialized: boolean }> {
  const stored = await getLocalKvJson<Stored | null>(LOCAL_KV_KEYS.aiPreferences, null);
  return { preferences: { ...DEFAULT_AI_PREFERENCES, ...(stored?.preferences ?? {}) }, initialized: stored !== null };
}

export async function savePreferences(body: Record<string, unknown>): Promise<{ preferences: AIPreferences; initialized: boolean }> {
  let patch: ReturnType<typeof sanitizePreferences>;
  try {
    patch = sanitizePreferences(body);
  } catch (error) {
    throw new AIRequestError(error instanceof Error ? error.message : "Those settings are not valid.", 400, "invalid_preferences");
  }
  const current = await preferencesAnswer();
  const next = { ...current.preferences, ...patch };
  await setLocalKvJson(LOCAL_KV_KEYS.aiPreferences, { preferences: next } satisfies Stored);
  return { preferences: next, initialized: true };
}
