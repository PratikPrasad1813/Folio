import test from "node:test";
import assert from "node:assert/strict";
import { ACTION_BY_ID } from "@/lib/folio-ai/actions";
import { ActionExecutionError, type Row } from "@/lib/folio-ai/action-runner";
import { calendarActionAllowed, calendarRefusal, calendarRules, calendarRulesShort, eventWhen, eventsBetween, inPersonsZone, listRange, prepareCalendarParams } from "@/lib/folio-ai/calendar-access";
import { runCalendarAction, type CalendarBackend } from "@/lib/folio-ai/calendar-steps";
import { FOLIO_AI_EVENT_NOTE, buildEventBody, withFolioAINote } from "@/lib/google-events";

const ZONE = "Asia/Kolkata";

/** A calendar that only remembers what it was asked. */
function fakeCalendar(options: { connected?: boolean; events?: Row[] } = {}) {
  const calls: { what: string; value: unknown }[] = [];
  const calendar: CalendarBackend = {
    async list(from, to) { calls.push({ what: "list", value: { from, to } }); return { connected: options.connected ?? true, events: options.events ?? [] }; },
    async create(params) { calls.push({ what: "create", value: params }); return { id: "evt_1", title: params.title }; },
    async update(id, params) { calls.push({ what: "update", value: { id, params } }); return { id, title: "Changed" }; },
    async remove(id) { calls.push({ what: "remove", value: id }); },
  };
  return { calendar, calls };
}

test("off allows nothing, read only lets the calendar be listed, write allows all four", () => {
  const ids = ["list_calendar_events", "create_calendar_event", "update_calendar_event", "delete_calendar_event"];
  assert.deepEqual(ids.map(id => calendarActionAllowed(id, "off")), [false, false, false, false]);
  assert.deepEqual(ids.map(id => calendarActionAllowed(id, "read")), [true, false, false, false]);
  assert.deepEqual(ids.map(id => calendarActionAllowed(id, "write")), [true, true, true, true]);
  assert.equal(calendarActionAllowed("create_task", "off"), true);
  assert.match(calendarRefusal("create_calendar_event", "off") ?? "", /AI Settings/);
  assert.match(calendarRefusal("create_calendar_event", "read") ?? "", /Read and write/);
  assert.equal(calendarRefusal("create_calendar_event", "write"), null);
});

test("the instructions say what the model may do", () => {
  assert.match(calendarRules("off"), /Never plan a calendar action/);
  assert.match(calendarRules("read"), /Never create/);
  assert.match(calendarRules("write"), /free gaps/);
  assert.match(calendarRulesShort("off"), /AI Settings/);
  assert.match(calendarRulesShort("write"), /free gaps/);
});

test("a time with no offset is read on the person's own clock", () => {
  assert.equal(inPersonsZone("2026-12-24T09:00", ZONE), "2026-12-24T03:30:00.000Z");
  assert.equal(inPersonsZone("2026-12-24T09:00:00+05:30", ZONE), "2026-12-24T09:00:00+05:30");
  assert.equal(inPersonsZone("2026-12-24T03:30:00Z", ZONE), "2026-12-24T03:30:00Z");
});

test("an event Folio AI adds is marked, timed in the person's zone, and an all-day one ends the next day", () => {
  const timed = prepareCalendarParams("create_calendar_event", { title: "Study", start: "2026-12-24T09:00", end: "2026-12-24T10:00", allDay: false }, ZONE);
  assert.equal(timed.start, "2026-12-24T03:30:00.000Z");
  assert.equal(timed.timeZone, ZONE);
  assert.equal(timed.source, "folio-ai");
  assert.equal(timed.description, FOLIO_AI_EVENT_NOTE);
  const allDay = prepareCalendarParams("create_calendar_event", { title: "Trip", start: "2026-12-24", end: "2026-12-24", allDay: true }, ZONE);
  assert.equal(allDay.end, "2026-12-25");
  const changed = prepareCalendarParams("update_calendar_event", { eventId: "abcdef", title: "New" }, ZONE);
  assert.equal(changed.description, undefined);
  assert.equal(changed.source, undefined);
  assert.equal(changed.timeZone, undefined);
  assert.equal(withFolioAINote(withFolioAINote("Read")), `Read\n\n${FOLIO_AI_EVENT_NOTE}`);
});

test("the event sent to Google carries the Folio AI mark and the task", () => {
  const body = buildEventBody({ summary: "Study", start: "2026-12-24T03:30:00.000Z", end: "2026-12-24T04:30:00.000Z", allDay: false, createdByFolioAI: true, taskId: "t1" });
  assert.deepEqual(body.extendedProperties, { private: { folioCreatedBy: "folio-ai", folioTaskId: "t1" } });
  const own = buildEventBody({ summary: "Mine", start: "2026-12-24", end: "2026-12-25", allDay: true });
  assert.equal("extendedProperties" in own && own.extendedProperties !== undefined, false);
});

test("listing covers a week either side of today unless told otherwise", () => {
  const now = new Date("2026-12-23T20:00:00Z"); // already the 24th in India
  assert.deepEqual(listRange({}, ZONE, now), { from: "2026-12-17", to: "2026-12-31" });
  assert.deepEqual(listRange({ from: "2026-12-30", to: "2026-12-25" }, ZONE, now), { from: "2026-12-25", to: "2026-12-30" });
});

test("when an event is, in words", () => {
  assert.equal(eventWhen("2026-12-24T09:00", "2026-12-24T10:00", false, ZONE), "24 Dec, 09:00 – 10:00");
  assert.equal(eventWhen("2026-12-24T03:30:00.000Z", "2026-12-24T04:30:00.000Z", false, ZONE), "24 Dec, 09:00 – 10:00");
  assert.equal(eventWhen("2026-12-24T23:00", "2026-12-25T01:00", false, ZONE), "24 Dec, 23:00 – 25 Dec, 01:00");
  assert.equal(eventWhen("2026-12-24", "2026-12-25", true, ZONE), "24 Dec, all day");
  assert.equal(eventWhen("2026-12-24", "2026-12-27", true, ZONE), "24 Dec – 26 Dec, all day");
  assert.equal(eventWhen(undefined, undefined, false, ZONE), "");
});

test("events are filtered by the person's own days, including around midnight", () => {
  const timed = (id: string, startAt: string, endAt: string) => ({ id, allDay: false, startAt, endAt, startDate: null, endDate: null });
  const events = [
    timed("just-after-midnight", "2026-12-23T19:00:00Z", "2026-12-23T19:30:00Z"), // 00:30 on the 24th in India
    timed("ends-at-midnight", "2026-12-23T17:30:00Z", "2026-12-23T18:30:00Z"), // 23:00 – 00:00 on the 23rd
    timed("next-day", "2026-12-24T19:00:00Z", "2026-12-24T20:00:00Z"), // already the 25th
    { id: "all-day", allDay: true, startAt: null, endAt: null, startDate: "2026-12-24", endDate: "2026-12-25" },
    { id: "all-day-before", allDay: true, startAt: null, endAt: null, startDate: "2026-12-23", endDate: "2026-12-24" },
  ];
  assert.deepEqual(eventsBetween(events, "2026-12-24", "2026-12-24", ZONE).map(event => event.id), ["just-after-midnight", "all-day"]);
});

test("nothing runs on a calendar the person has not allowed", async () => {
  const { calendar, calls } = fakeCalendar();
  const run = (id: string, access: "off" | "read", params: Row) => runCalendarAction(ACTION_BY_ID[id], params, { access, timezone: ZONE }, calendar);
  await assert.rejects(run("list_calendar_events", "off", {}), ActionExecutionError);
  await assert.rejects(run("create_calendar_event", "read", { title: "x", start: "2026-12-24T09:00", end: "2026-12-24T10:00" }), ActionExecutionError);
  await assert.rejects(run("delete_calendar_event", "read", { eventId: "abcdef" }), ActionExecutionError);
  assert.equal(calls.length, 0);
});

test("an allowed event is added in the person's time and its id comes back", async () => {
  const { calendar, calls } = fakeCalendar();
  const params = ACTION_BY_ID.create_calendar_event.validate({ title: "Study", start: "2026-12-24 09:00", end: "2026-12-24 10:00" });
  const result = await runCalendarAction(ACTION_BY_ID.create_calendar_event, params, { access: "write", timezone: ZONE }, calendar);
  assert.equal(result.ok, true);
  assert.deepEqual(result.result, { id: "evt_1" });
  assert.equal(result.summary, "Added “Study” to Google Calendar: 24 Dec, 09:00 – 10:00.");
  const sent = calls[0].value as Row;
  assert.equal(sent.start, "2026-12-24T03:30:00.000Z");
  assert.equal(sent.source, "folio-ai");
});

test("a change keeps the event id out of the body, and a calendar that is not connected says so", async () => {
  const { calendar, calls } = fakeCalendar();
  await runCalendarAction(ACTION_BY_ID.update_calendar_event, { eventId: "abcdef", title: "New" }, { access: "write", timezone: ZONE }, calendar);
  assert.deepEqual(calls[0].value, { id: "abcdef", params: { title: "New" } });
  await assert.rejects(
    runCalendarAction(ACTION_BY_ID.list_calendar_events, {}, { access: "read", timezone: ZONE }, fakeCalendar({ connected: false }).calendar),
    /isn’t connected/,
  );
});

test("event ids from Google and from Folio are both accepted, anything else is not", () => {
  const check = (eventId: string) => ACTION_BY_ID.delete_calendar_event.validate({ eventId }).eventId;
  assert.equal(check("11111111-1111-4111-8111-11111111AAAA"), "11111111-1111-4111-8111-11111111aaaa");
  assert.equal(check("4s8k1o2n9abc_20261224T033000Z"), "4s8k1o2n9abc_20261224T033000Z");
  assert.equal(check("[abc123def] Study block"), "abc123def");
  assert.throws(() => check("Study block"));
  assert.throws(() => check("../x"));
});
