import { eq } from "drizzle-orm";
import { db } from "@/db";
import { folioAiPreferences } from "@/db/schema";
import { ensureSchema } from "@/db/migrate";
import type { AIPreferences, AssistantPresentation, AssistantStyle, CalendarAccess } from "@/lib/folio-ai/types";
import { CALENDAR_ACCESS } from "@/lib/folio-ai/types";
import { DEFAULT_AI_PREFERENCES } from "@/lib/folio-ai/preferences-shared";

export { DEFAULT_AI_PREFERENCES, sanitizePreferences } from "@/lib/folio-ai/preferences-shared";

export interface AIPreferencesResult {
  preferences: AIPreferences;
  initialized: boolean;
}
export async function getAIPreferences(userId: string): Promise<AIPreferencesResult> {
  await ensureSchema();
  const [row] = await db.select().from(folioAiPreferences).where(eq(folioAiPreferences.userId, userId)).limit(1);
  if (row) {
    return {
      preferences: {
        assistantName: row.assistantName || DEFAULT_AI_PREFERENCES.assistantName,
        presentation: (row.presentation as AssistantPresentation) || "neutral",
        style: (row.style as AssistantStyle) || "friendly",
        modelPreference: "automatic",
        selectedModelId: null,
        calendarAccess: CALENDAR_ACCESS.includes(row.calendarAccess as CalendarAccess) ? row.calendarAccess as CalendarAccess : "off",
      },
      initialized: true,
    };
  }
  const defaults: typeof folioAiPreferences.$inferInsert = {
    userId,
    assistantName: DEFAULT_AI_PREFERENCES.assistantName,
    presentation: "neutral",
    style: "friendly",
    modelPreference: "automatic",
    selectedModelId: null,
    calendarAccess: "off",
  };
  await db.insert(folioAiPreferences).values(defaults).onConflictDoNothing({ target: folioAiPreferences.userId });
  return { preferences: { ...DEFAULT_AI_PREFERENCES }, initialized: false };
}

export async function saveAIPreferences(userId: string, patch: Partial<AIPreferences>): Promise<AIPreferencesResult> {
  await ensureSchema();
  const current = await getAIPreferences(userId);
  const next: AIPreferences = { ...current.preferences, ...patch };
  await db.insert(folioAiPreferences).values({
    userId,
    assistantName: next.assistantName,
    presentation: next.presentation,
    style: next.style,
    modelPreference: "automatic",
    selectedModelId: null,
    calendarAccess: next.calendarAccess,
    updatedAt: new Date(),
  }).onConflictDoUpdate({
    target: folioAiPreferences.userId,
    set: {
      assistantName: next.assistantName,
      presentation: next.presentation,
      style: next.style,
      modelPreference: "automatic",
      selectedModelId: null,
      calendarAccess: next.calendarAccess,
      updatedAt: new Date(),
    },
  });
  return { preferences: next, initialized: true };
}