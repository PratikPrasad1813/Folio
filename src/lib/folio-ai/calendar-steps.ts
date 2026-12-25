/**
 * Carrying out the calendar steps of an approved plan. Folio's server and the desktop app (for a person with no
 * account) share this, so the calendar behaves the same for both: only the way to reach Google differs.
 */
import { ActionExecutionError, plural, type Row } from "@/lib/folio-ai/action-runner";
import type { AIActionDefinition } from "@/lib/folio-ai/actions";
import { calendarRefusal, eventWhen, eventsBetween, listRange, prepareCalendarParams, type DatedEvent } from "@/lib/folio-ai/calendar-access";
import type { AIActionResult, CalendarAccess } from "@/lib/folio-ai/types";

export interface CalendarBackend {
  list(from: string, to: string): Promise<{ connected: boolean; events: Row[] }>;
  /** Returns the new event. */
  create(params: Row): Promise<Row>;
  /** Returns the changed event. */
  update(eventId: string, params: Row): Promise<Row>;
  remove(eventId: string): Promise<void>;
}

const NOT_CONNECTED = "Google Calendar isn’t connected. Connect it in Settings → Integrations first.";
const quote = (value: unknown) => `“${String(value ?? "")}”`;
const without = (params: Row, key: string): Row => Object.fromEntries(Object.entries(params).filter(([name]) => name !== key));

export async function runCalendarAction(
  action: AIActionDefinition,
  params: Row,
  settings: { access: CalendarAccess; timezone: string },
  calendar: CalendarBackend,
): Promise<AIActionResult> {
  const { access, timezone } = settings;
  // Checked here as well as when the model is told what it can do: what was not allowed never runs.
  const refusal = calendarRefusal(action.id, access);
  if (refusal) throw new ActionExecutionError(refusal);

  switch (action.id) {
    case "list_calendar_events": {
      const { from, to } = listRange(params, timezone);
      const data = await calendar.list(from, to);
      if (!data.connected) throw new ActionExecutionError(NOT_CONNECTED);
      const events = eventsBetween(data.events as unknown as (DatedEvent & Row)[], from, to, timezone);
      return { actionId: action.id, ok: true, summary: `Found ${plural(events.length, "calendar event")}${events.length ? `: ${events.slice(0, 5).map(entry => quote(entry.title)).join(", ")}${events.length > 5 ? "…" : ""}` : ""}.`, result: { events: events.slice(0, 20) } };
    }
    case "create_calendar_event": {
      const event = await calendar.create(prepareCalendarParams(action.id, params, timezone));
      const when = eventWhen(params.start, params.end, params.allDay, timezone);
      return { actionId: action.id, ok: true, summary: `Added ${quote(event.title ?? params.title)} to Google Calendar${when ? `: ${when}` : ""}.`, result: { id: event.id } };
    }
    case "update_calendar_event": {
      const event = await calendar.update(String(params.eventId), without(prepareCalendarParams(action.id, params, timezone), "eventId"));
      return { actionId: action.id, ok: true, summary: `Updated calendar event ${quote(event.title)}.`, result: { id: event.id } };
    }
    case "delete_calendar_event": {
      await calendar.remove(String(params.eventId));
      return { actionId: action.id, ok: true, summary: "Deleted the calendar event.", result: { deleted: true } };
    }
    default:
      throw new ActionExecutionError(`“${action.id}” is not something Folio AI can do yet.`);
  }
}
