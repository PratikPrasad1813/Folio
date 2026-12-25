/**
 * What Folio AI may do with Google Calendar, and the small calendar rules shared by the server and the desktop app.
 *
 * The person chooses in AI Settings: Off (the default), Read, or Read and write. The choice decides what the model is
 * shown, which calendar actions it is told about, and what is allowed to run: a plan is checked again when it is
 * carried out, so a model that asks for something it was never offered is refused.
 */
import { withFolioAINote } from "@/lib/google-events";
import { getZonedParts, localDateTimeToUtc, shiftDateKey } from "@/lib/timezone";
import type { CalendarAccess } from "@/lib/folio-ai/types";

export const CALENDAR_ACTION_IDS = ["list_calendar_events", "create_calendar_event", "update_calendar_event", "delete_calendar_event"] as const;

const isCalendarAction = (id: string): boolean => (CALENDAR_ACTION_IDS as readonly string[]).includes(id);

/** May this action be offered, or run, with this access? Actions that are not about the calendar always may. */
export function calendarActionAllowed(id: string, access: CalendarAccess): boolean {
  if (!isCalendarAction(id)) return true;
  if (access === "write") return true;
  return access === "read" && id === "list_calendar_events";
}

/** The plain sentence for an action that is not allowed, or null when it is. */
export function calendarRefusal(id: string, access: CalendarAccess): string | null {
  if (calendarActionAllowed(id, access)) return null;
  return access === "off"
    ? "Folio AI is not allowed to use your Google Calendar. You can allow it in AI Settings, under Google Calendar."
    : "Folio AI may only read your Google Calendar. To let it add or change events, choose “Read and write” in AI Settings, under Google Calendar.";
}

/** The calendar part of the instructions, for the larger cloud models. */
export function calendarRules(access: CalendarAccess): string {
  if (access === "off") {
    return "## Google Calendar\nThe person has not allowed you to use their Google Calendar. Never plan a calendar action. If they ask about their calendar, say they can allow it in AI Settings, under Google Calendar.";
  }
  if (access === "read") {
    return "## Google Calendar\nYou may read the calendar (the events in the snapshot) but not change it. Never create, change or delete events. If they want time blocked, offer tasks with dates, or say they can choose “Read and write” in AI Settings.";
  }
  return `## Google Calendar and planning a day
- Times are written as YYYY-MM-DDTHH:MM in the person's own timezone (the one in the snapshot), for example 2030-01-15T09:30.
- To plan a day or a week: read the events already in the snapshot and the tasks that are due, then add time blocks with create_calendar_event only in free gaps, never on top of an event. Unless the person says otherwise, keep blocks between 08:00 and 20:00, leave short breaks between them, and put the most important work first. Link a block to its task with taskId.
- The person sees every event before it is added, and can undo it afterwards.`;
}

/** The same, as short as it can be, for models on this computer. */
export function calendarRulesShort(access: CalendarAccess): string {
  if (access === "off") return "You may not use Google Calendar, so plan no calendar events. Say kindly that it can be allowed in AI Settings, under Google Calendar, and offer tasks with dates instead.";
  if (access === "read") return "You may read the calendar in the snapshot, but never create or change events.";
  return "Calendar times look like 2030-01-15T09:30, in the person's timezone. To plan a day, add events only in free gaps (08:00 to 20:00), never over another event, with short breaks.";
}

const LOCAL_TIME = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?$/;

/**
 * A time written without a timezone ("2030-01-15T09:30") means the person's own clock: it becomes the exact moment
 * in their timezone. A time that already says its offset, or anything else, is returned unchanged.
 */
export function inPersonsZone(value: string, timezone: string): string {
  const match = LOCAL_TIME.exec(value.trim());
  if (!match) return value;
  const instant = localDateTimeToUtc(match[1], match[2], timezone);
  return instant ? instant.toISOString() : value;
}

/**
 * Gets an add or change step ready to send to Google Calendar: times are read on the person's own clock, an all-day
 * event ends the day after its last day, and an event Folio AI adds says so.
 */
export function prepareCalendarParams(id: string, params: Record<string, unknown>, timezone: string): Record<string, unknown> {
  const next = { ...params };
  if (next.allDay === true) {
    if (typeof next.start === "string" && typeof next.end === "string" && next.end <= next.start) next.end = shiftDateKey(next.start.slice(0, 10), 1);
  } else {
    let timed = false;
    for (const key of ["start", "end"] as const) {
      const value = next[key];
      if (typeof value !== "string") continue;
      next[key] = inPersonsZone(value, timezone);
      timed = true;
    }
    if (timed) next.timeZone = timezone;
  }
  if (id === "create_calendar_event") {
    next.description = withFolioAINote(typeof next.description === "string" ? next.description : "");
    next.source = "folio-ai";
  }
  return next;
}

/** The days a "list events" step asks about: by default the week before and the week after today. */
export function listRange(params: Record<string, unknown>, timezone: string, now = new Date()): { from: string; to: string } {
  const today = getZonedParts(now, timezone).dateKey;
  const from = typeof params.from === "string" && params.from ? params.from : shiftDateKey(today, -7);
  const to = typeof params.to === "string" && params.to ? params.to : shiftDateKey(today, 7);
  return from <= to ? { from, to } : { from: to, to: from };
}

/** When an event is, in the person's own timezone, such as "24 Dec, 09:00 – 10:00". */
export function eventWhen(start: unknown, end: unknown, allDay: unknown, timezone: string): string {
  if (typeof start !== "string" || !start) return "";
  const day = (date: Date, zone: string) => new Intl.DateTimeFormat("en-GB", { timeZone: zone, day: "numeric", month: "short" }).format(date);
  if (allDay === true) {
    const first = new Date(`${start.slice(0, 10)}T12:00:00Z`);
    if (Number.isNaN(first.getTime())) return "";
    // The end date of an all-day event is the day after its last day.
    const lastDay = typeof end === "string" && /^\d{4}-\d{2}-\d{2}/.test(end) ? shiftDateKey(end.slice(0, 10), -1) : "";
    const last = lastDay > start.slice(0, 10) ? ` – ${day(new Date(`${lastDay}T12:00:00Z`), "UTC")}` : "";
    return `${day(first, "UTC")}${last}, all day`;
  }
  const from = new Date(inPersonsZone(start, timezone));
  if (Number.isNaN(from.getTime())) return "";
  const zone = getZonedParts(from, timezone);
  const to = typeof end === "string" && end ? new Date(inPersonsZone(end, timezone)) : null;
  const until = to && !Number.isNaN(to.getTime()) ? ` – ${getZonedParts(to, timezone).dateKey === zone.dateKey ? "" : `${day(to, timezone)}, `}${getZonedParts(to, timezone).timeKey}` : "";
  return `${day(from, timezone)}, ${zone.timeKey}${until}`;
}

export interface DatedEvent { allDay: boolean; startAt: Date | string | null; endAt: Date | string | null; startDate: string | null; endDate: string | null }

function localDay(value: Date | string | null, timezone: string): string {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const part = (type: string) => parts.find(entry => entry.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/**
 * The events that fall on any day from `from` to `to` (both included), by the person's own calendar. An event that
 * runs across midnight belongs to both days. An all-day event's end date is the day after its last day.
 */
export function eventsBetween<T extends DatedEvent>(events: T[], from: string, to: string, timezone: string): T[] {
  return events.filter(event => {
    if (event.allDay) {
      const start = event.startDate ?? "";
      const end = event.endDate ?? "";
      return Boolean(start) && start <= to && (start >= from || end > from);
    }
    const start = localDay(event.startAt, timezone);
    // An event that ends exactly at midnight does not reach into the next day.
    const endInstant = event.endAt ? new Date(new Date(event.endAt).getTime() - 1) : event.startAt;
    const end = localDay(endInstant, timezone) || start;
    return Boolean(start) && start <= to && (end < start ? start : end) >= from;
  });
}
