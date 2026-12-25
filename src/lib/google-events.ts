/**
 * The parts of talking to Google Calendar that the server and the desktop app share: how an event is written and
 * read. No secrets and nothing that only exists on a server, so the app on a computer can use it too.
 */

/** Written under an event Folio AI added, so the person can tell it from their own. */
export const FOLIO_AI_EVENT_NOTE = "Added by Folio AI";

export function withFolioAINote(description: string): string {
  const text = description.trim();
  return text.includes(FOLIO_AI_EVENT_NOTE) ? text : [text, FOLIO_AI_EVENT_NOTE].filter(Boolean).join("\n\n");
}

export interface EventBodyInput {
  summary: string;
  description?: string | null;
  location?: string | null;
  start: string;
  end: string;
  timeZone?: string | null;
  allDay: boolean;
  /** Set on events Folio AI adds. */
  createdByFolioAI?: boolean;
  /** The Folio task the event is time for. */
  taskId?: string | null;
}

export function buildEventBody(draft: EventBodyInput) {
  const start = draft.allDay ? { date: draft.start } : { dateTime: draft.start, timeZone: draft.timeZone ?? undefined };
  const end = draft.allDay ? { date: draft.end } : { dateTime: draft.end, timeZone: draft.timeZone ?? undefined };
  const marks = {
    ...(draft.createdByFolioAI ? { folioCreatedBy: "folio-ai" } : {}),
    ...(draft.taskId ? { folioTaskId: draft.taskId } : {}),
  };
  return {
    summary: draft.summary,
    description: draft.description || undefined,
    location: draft.location || undefined,
    start,
    end,
    ...(Object.keys(marks).length ? { extendedProperties: { private: marks } } : {}),
  };
}
