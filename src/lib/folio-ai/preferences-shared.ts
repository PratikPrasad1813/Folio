/**
 * Folio AI assistant preferences: the defaults and the checks on a change.
 * Kept apart from the database code so the desktop app (which has no database
 * module) can use the very same rules for a local user.
 */
import type { AIPreferences, AssistantPresentation, AssistantStyle, CalendarAccess } from "@/lib/folio-ai/types";
import { ASSISTANT_PRESENTATIONS, ASSISTANT_STYLES, CALENDAR_ACCESS } from "@/lib/folio-ai/types";

export const DEFAULT_AI_PREFERENCES: AIPreferences = {
  assistantName: "Folio AI",
  presentation: "neutral",
  style: "friendly",
  modelPreference: "automatic",
  selectedModelId: null,
  calendarAccess: "off",
};

export function sanitizePreferences(input: Record<string, unknown>): Partial<AIPreferences> {
  const patch: Partial<AIPreferences> = {};
  if ("assistantName" in input) {
    const name = typeof input.assistantName === "string" ? input.assistantName.trim() : "";
    if (!name || name.length > 40 || /[\u0000-\u001f]/.test(name)) throw new Error("Assistant name must be 1–40 characters.");
    patch.assistantName = name;
  }
  if ("presentation" in input) {
    const value = input.presentation as AssistantPresentation;
    if (!ASSISTANT_PRESENTATIONS.includes(value)) throw new Error("Choose a valid assistant presentation.");
    patch.presentation = value;
  }
  if ("style" in input) {
    const value = input.style as AssistantStyle;
    if (!ASSISTANT_STYLES.includes(value)) throw new Error("Choose a valid communication style.");
    patch.style = value;
  }
  if ("calendarAccess" in input) {
    const value = input.calendarAccess as CalendarAccess;
    if (!CALENDAR_ACCESS.includes(value)) throw new Error("Choose what Folio AI may do with Google Calendar: Off, Read, or Read and write.");
    patch.calendarAccess = value;
  }
  return patch;
}
