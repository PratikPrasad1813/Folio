/**
 * Google Calendar for a person who keeps Folio on this computer only.
 *
 * It answers the same requests Folio's server answers (/api/integrations/google/…), so the calendar screens and
 * Folio AI work exactly as they do with an account. The difference is where things go: this computer signs in to
 * Google itself (in the person's own browser, with a one-time code that comes back to this computer), keeps the
 * lasting key in the computer's password store, and talks to Google directly. Nothing about the calendar is ever
 * sent to Folio.
 *
 * Google asks every app to have its own "OAuth client". For this computer it is a "Desktop app" client, put into
 * Folio when it is built (see .env.example). Without one, the screens say so and nothing else changes.
 */
import { invoke } from "@tauri-apps/api/core";
import { deleteLocalKv, getLocalKvJson, LOCAL_KV_KEYS, setLocalKvJson } from "@/lib/desktop/local-db";
import { readLocalUser } from "@/lib/desktop/local-user";
import { deleteDeviceKey, deviceFetch, loadDeviceKey, saveDeviceKey, type KeyStorage } from "@/lib/desktop/local-api/device";
import { ok, problem, readBody } from "@/lib/desktop/local-api/respond";
import { AIRequestError } from "@/lib/folio-ai/errors";
import type { ContextEvent } from "@/lib/folio-ai/workspace-context";
import { buildEventBody } from "@/lib/google-events";
import { getZonedParts, shiftDateKey } from "@/lib/timezone";
import type { GoogleCalendarInfo, GoogleEventInfo } from "@/components/integrations/google";

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const API = "https://www.googleapis.com/calendar/v3";
const SCOPE_READ = "https://www.googleapis.com/auth/calendar.readonly";
const SCOPE_WRITE = "https://www.googleapis.com/auth/calendar.events";
const SCOPE_ALL = "https://www.googleapis.com/auth/calendar";
/** The name of the lasting key in the computer's password store. */
const SECRET_NAME = "google-calendar";
/** A person with very many calendars still gets an answer in reasonable time. */
const MAX_CALENDARS_READ = 25;
const MAX_PAGES = 4;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const RFC3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const NOT_BUILT = "This copy of Folio was built without a Google connection for this computer. See “Google Calendar” in Folio’s documentation.";
const NOT_CONNECTED = "Connect Google Calendar first.";
const RECONNECT = "Google no longer allows Folio to use this calendar. Connect Google Calendar again.";
const UNREACHABLE = "Folio could not reach Google Calendar. Check your internet connection and try again.";
const READ_ONLY = "Folio doesn’t have permission to change events. Turn on event access in Settings → Integrations.";

interface Stored {
  email: string;
  name: string;
  scopes: string[];
  writeEnabled: boolean;
  calendars: GoogleCalendarInfo[];
  lastSync: { at: string | null; status: string; detail: { message?: string } | null };
  connectionError: string | null;
  storage: KeyStorage;
}

interface GoogleTime { dateTime?: string; date?: string; timeZone?: string }
interface RemoteEvent {
  id: string;
  status?: string;
  summary?: string;
  description?: string;
  location?: string;
  htmlLink?: string;
  organizer?: { email?: string };
  attendees?: unknown[];
  start?: GoogleTime;
  end?: GoogleTime;
  extendedProperties?: { private?: Record<string, string> };
}
interface RemoteCalendar { id: string; summary?: string; summaryOverride?: string; backgroundColor?: string; primary?: boolean }
interface TokenAnswer { access_token?: string; expires_in?: number; refresh_token?: string; scope?: string; error?: string }

/** The short-lived key, kept only while the app is open. */
let access: { token: string; expiresAt: number } | null = null;
/** Why the last attempt to connect did not finish, for the screen that is waiting for it. */
let connectError: string | null = null;

function googleClient(): { id: string; secret: string } | null {
  // Written out in full so the build can put the values in.
  const id = process.env.NEXT_PUBLIC_FOLIO_GOOGLE_DESKTOP_CLIENT_ID ?? "";
  const secret = process.env.NEXT_PUBLIC_FOLIO_GOOGLE_DESKTOP_CLIENT_SECRET ?? "";
  return id && secret ? { id, secret } : null;
}

const canRead = (scopes: string[]) => scopes.includes(SCOPE_READ) || scopes.includes(SCOPE_ALL);
const canWriteWith = (scopes: string[]) => scopes.includes(SCOPE_WRITE) || scopes.includes(SCOPE_ALL);

async function readStored(): Promise<Stored | null> {
  const stored = await getLocalKvJson<Stored | null>(LOCAL_KV_KEYS.googleCalendar, null);
  return stored && typeof stored.email === "string" && Array.isArray(stored.scopes) && Array.isArray(stored.calendars) ? stored : null;
}

const writeStored = (stored: Stored) => setLocalKvJson(LOCAL_KV_KEYS.googleCalendar, stored);

async function personTimezone(): Promise<string> {
  return (await readLocalUser())?.timezone || "UTC";
}

/* ------------------------------------------------------------------ */
/* talking to Google                                                    */
/* ------------------------------------------------------------------ */

async function send(url: string, init: RequestInit): Promise<Response> {
  try {
    return await deviceFetch(url, init);
  } catch {
    throw new AIRequestError(UNREACHABLE, 502, "google_unreachable");
  }
}

async function tokenRequest(fields: Record<string, string>): Promise<TokenAnswer> {
  const response = await send(TOKEN_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: new URLSearchParams(fields).toString() });
  const data = (await response.json().catch(() => ({}))) as TokenAnswer;
  if (!response.ok || !data.access_token) {
    if (data.error === "invalid_grant") throw new AIRequestError(RECONNECT, 401, "reconnect_google");
    if (data.error === "invalid_client") throw new AIRequestError("Google did not accept this copy of Folio. Its Google client needs to be checked.", 502, "google_client");
    throw new AIRequestError("Google did not accept the connection. Please try again in a moment.", 502, "google_token");
  }
  return data;
}

async function markBroken(stored: Stored, message: string): Promise<void> {
  access = null;
  await writeStored({ ...stored, connectionError: message });
}

async function accessToken(stored: Stored): Promise<string> {
  if (access && access.expiresAt > Date.now() + 60_000) return access.token;
  const client = googleClient();
  if (!client) throw new AIRequestError(NOT_BUILT, 503, "not_configured");
  const secret = await loadDeviceKey(SECRET_NAME).catch(() => null);
  if (!secret?.value) {
    const message = "Folio could not open your saved Google key on this computer. Connect Google Calendar again.";
    await markBroken(stored, message);
    throw new AIRequestError(message, 401, "reconnect_google");
  }
  try {
    const answer = await tokenRequest({ client_id: client.id, client_secret: client.secret, refresh_token: secret.value, grant_type: "refresh_token" });
    access = { token: String(answer.access_token), expiresAt: Date.now() + (answer.expires_in ?? 3600) * 1000 };
    return access.token;
  } catch (error) {
    if (error instanceof AIRequestError && error.code === "reconnect_google") await markBroken(stored, error.message);
    throw error;
  }
}

/** A Google Calendar answer that is not a success, in plain words. */
function googleFailure(status: number): AIRequestError {
  if (status === 401) return new AIRequestError(RECONNECT, 401, "reconnect_google");
  if (status === 403) return new AIRequestError("Google did not allow that. The calendar may be read-only, or the permission is missing.", 403, "google_forbidden");
  if (status === 404 || status === 410) return new AIRequestError("That event is no longer in Google Calendar.", 410, "event_gone");
  if (status === 429) return new AIRequestError("Google Calendar is busy. Please try again in a minute.", 429, "google_busy");
  return new AIRequestError("Google Calendar could not do that just now. Please try again.", 502, "google_failed");
}

async function api<T>(stored: Stored, path: string, init: RequestInit = {}, retry = true): Promise<T> {
  const token = await accessToken(stored);
  const response = await send(`${API}${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, Accept: "application/json", ...(init.body ? { "Content-Type": "application/json" } : {}) } });
  if (response.status === 401 && retry) {
    access = null;
    return api(stored, path, init, false);
  }
  if (!response.ok) {
    if (response.status === 401) await markBroken(stored, RECONNECT);
    throw googleFailure(response.status);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json().catch(() => ({}))) as T;
}

async function fetchCalendars(token: string | null, stored: Stored | null): Promise<GoogleCalendarInfo[]> {
  const path = "/users/me/calendarList?maxResults=250&showHidden=false";
  let items: RemoteCalendar[];
  if (token) {
    const response = await send(`${API}${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } });
    if (!response.ok) throw googleFailure(response.status);
    items = ((await response.json().catch(() => ({}))) as { items?: RemoteCalendar[] }).items ?? [];
  } else {
    items = (await api<{ items?: RemoteCalendar[] }>(stored as Stored, path)).items ?? [];
  }
  const before = new Map((stored?.calendars ?? []).map(calendar => [calendar.calendarId, calendar]));
  return items
    .map(item => {
      const visible = before.get(item.id)?.visible ?? true;
      return { calendarId: item.id, summary: item.summaryOverride ?? item.summary ?? item.id, backgroundColor: item.backgroundColor ?? null, primary: Boolean(item.primary), selected: visible, visible, lastError: null };
    })
    .sort((a, b) => Number(b.primary) - Number(a.primary) || a.summary.localeCompare(b.summary));
}

/* ------------------------------------------------------------------ */
/* connect and disconnect                                               */
/* ------------------------------------------------------------------ */

function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value: string): string {
  const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(Uint8Array.from(binary, character => character.charCodeAt(0)));
}

const randomText = (bytes: number) => base64Url(crypto.getRandomValues(new Uint8Array(bytes)));

interface Flow { state: string; verifier: string; redirect: string; client: { id: string; secret: string } }

/** Waits for the answer from the person's browser, then keeps the connection. */
async function finishConnect(flow: Flow): Promise<void> {
  try {
    const answer = await invoke<{ code: string | null; error: string | null }>("google_loopback_wait", { state: flow.state });
    if (!answer.code) {
      connectError = answer.error === "access_denied" ? "You cancelled on Google’s screen, so nothing was connected." : "Google did not finish the connection. Please try again.";
      return;
    }
    const tokens = await tokenRequest({ grant_type: "authorization_code", code: answer.code, client_id: flow.client.id, client_secret: flow.client.secret, redirect_uri: flow.redirect, code_verifier: flow.verifier });
    const scopes = (tokens.scope ?? "").split(" ").filter(Boolean);
    if (!canRead(scopes)) {
      connectError = "Folio needs permission to see your calendar. Connect again and leave the calendar boxes ticked.";
      return;
    }
    if (!tokens.refresh_token) {
      connectError = "Google did not give Folio a lasting permission. Remove Folio at myaccount.google.com/permissions, then connect again.";
      return;
    }
    const before = await readStored();
    const calendars = await fetchCalendars(String(tokens.access_token), before);
    const primary = calendars.find(calendar => calendar.primary);
    let storage: KeyStorage;
    try {
      storage = await saveDeviceKey(SECRET_NAME, tokens.refresh_token);
    } catch (error) {
      connectError = error instanceof Error ? error.message : "Folio could not save your Google key on this computer.";
      return;
    }
    access = { token: String(tokens.access_token), expiresAt: Date.now() + (tokens.expires_in ?? 3600) * 1000 };
    await writeStored({
      email: primary?.calendarId ?? "",
      name: primary?.summary ?? "",
      scopes,
      writeEnabled: canWriteWith(scopes),
      calendars,
      lastSync: { at: new Date().toISOString(), status: "ok", detail: { message: "Google Calendar is connected." } },
      connectionError: null,
      storage,
    });
    connectError = null;
  } catch (error) {
    // A newer link replaced this one, or nobody finished in time: there is nothing to say.
    if (String(error).includes("cancelled")) return;
    connectError = error instanceof AIRequestError ? error.message : "Google Calendar could not be connected. Please try again.";
  }
}

async function connectLink(body: Record<string, unknown>): Promise<Response> {
  const client = googleClient();
  if (!client) return problem(NOT_BUILT, 503, "not_configured");
  const state = randomText(24);
  const verifier = randomText(48);
  let port: number;
  try {
    port = await invoke<number>("google_loopback_start", { state });
  } catch (error) {
    return problem(typeof error === "string" && error ? error : "Folio could not get ready to receive Google’s answer. Please try again.", 500, "loopback_failed");
  }
  const redirect = `http://127.0.0.1:${port}`;
  const challenge = base64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  const params = new URLSearchParams({
    client_id: client.id,
    redirect_uri: redirect,
    response_type: "code",
    scope: (body.write === true ? [SCOPE_READ, SCOPE_WRITE] : [SCOPE_READ]).join(" "),
    access_type: "offline",
    prompt: "consent",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  });
  connectError = null;
  void finishConnect({ state, verifier, redirect, client });
  return ok({ url: `${AUTH_URL}?${params}` });
}

async function status(): Promise<Response> {
  const stored = await readStored();
  if (!stored) {
    return ok({ connected: false, onThisComputer: true, connectError, ...(googleClient() ? {} : { notConfigured: true }) });
  }
  return ok({
    connected: !stored.connectionError,
    needsReauth: Boolean(stored.connectionError),
    onThisComputer: true,
    connectError,
    account: { email: stored.email, name: stored.name, picture: null },
    scopes: stored.scopes,
    writeEnabled: stored.writeEnabled,
    canWrite: stored.writeEnabled && canWriteWith(stored.scopes),
    calendars: stored.calendars,
    lastSync: stored.lastSync,
    connectionError: stored.connectionError,
  });
}

/** Tells Google to forget the permission. Best effort: Folio removes its own copy either way. */
async function revoke(): Promise<void> {
  try {
    const secret = await loadDeviceKey(SECRET_NAME);
    if (secret?.value) await send(REVOKE_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: secret.value }).toString(), signal: AbortSignal.timeout(10_000) });
  } catch {
    // Offline, or the key cannot be opened: the permission can still be removed at myaccount.google.com/permissions.
  }
}

/**
 * Removes the Google connection from this computer, also for "Delete my data". Returns false when the key could not
 * be removed, so nothing is forgotten that is still on the computer.
 */
export async function removeLocalCalendar(): Promise<boolean> {
  const stored = await readStored();
  if (stored) await revoke();
  try {
    await deleteDeviceKey(SECRET_NAME, stored?.storage === "keychain");
  } catch {
    return false;
  }
  await deleteLocalKv(LOCAL_KV_KEYS.googleCalendar);
  access = null;
  connectError = null;
  return true;
}

/* ------------------------------------------------------------------ */
/* events                                                               */
/* ------------------------------------------------------------------ */

/** The primary calendar's events keep Google's id; other calendars add which calendar they are in. */
function publicId(calendar: { calendarId: string; primary: boolean }, eventId: string): string {
  return calendar.primary ? eventId : `${base64Url(new TextEncoder().encode(calendar.calendarId))}.${eventId}`;
}

function parseId(id: string): { calendarId: string; eventId: string } | null {
  if (!/^[A-Za-z0-9_.-]{5,1500}$/.test(id)) return null;
  const dot = id.indexOf(".");
  if (dot === -1) return { calendarId: "primary", eventId: id };
  try {
    return { calendarId: fromBase64Url(id.slice(0, dot)), eventId: id.slice(dot + 1) };
  } catch {
    return null;
  }
}

function findCalendar(stored: Stored, calendarId: string): { calendarId: string; primary: boolean; summary: string | null; backgroundColor: string | null } {
  const known = stored.calendars.find(calendar => calendar.calendarId === calendarId || (calendarId === "primary" && calendar.primary));
  if (known) return known;
  return { calendarId, primary: calendarId === "primary", summary: null, backgroundColor: null };
}

function toEvent(remote: RemoteEvent, calendar: ReturnType<typeof findCalendar>, timezone: string): GoogleEventInfo {
  const allDay = Boolean(remote.start?.date);
  const moment = (time?: GoogleTime) => (time?.dateTime ? new Date(time.dateTime).toISOString() : time?.date ? `${time.date}T12:00:00.000Z` : null);
  const startAt = moment(remote.start);
  const endAt = moment(remote.end);
  const day = (time: GoogleTime | undefined, at: string | null) => time?.date ?? (at ? getZonedParts(new Date(at), timezone).dateKey : null);
  const taskId = remote.extendedProperties?.private?.folioTaskId;
  return {
    id: publicId(calendar, remote.id),
    calendarId: calendar.calendarId,
    googleEventId: remote.id,
    title: remote.summary || "(No title)",
    description: remote.description ?? "",
    location: remote.location ?? "",
    startAt,
    endAt,
    startDate: day(remote.start, startAt),
    endDate: day(remote.end, endAt),
    allDay,
    status: remote.status ?? "confirmed",
    htmlLink: remote.htmlLink ?? null,
    organizer: remote.organizer?.email ?? null,
    attendees: remote.attendees?.length ?? 0,
    timezone: remote.start?.timeZone ?? null,
    localDirty: false,
    taskId: taskId && UUID.test(taskId) ? taskId : null,
    summary: calendar.summary,
    color: calendar.backgroundColor,
  };
}

const eventsPath = (calendarId: string, eventId?: string) => `/calendars/${encodeURIComponent(calendarId)}/events${eventId ? `/${encodeURIComponent(eventId)}` : ""}`;

/** Every event from the shown calendars between the two days (with a day to spare for timezones). */
async function readRange(stored: Stored, from: string, to: string): Promise<GoogleEventInfo[]> {
  const timezone = await personTimezone();
  const timeMin = new Date(Date.parse(`${from}T00:00:00Z`) - 86_400_000).toISOString();
  const timeMax = new Date(Date.parse(`${to}T00:00:00Z`) + 2 * 86_400_000).toISOString();
  const shown = stored.calendars.filter(calendar => calendar.visible).slice(0, MAX_CALENDARS_READ);
  if (!shown.length) return [];
  // The short-lived key is fetched once, before the calendars are read side by side.
  await accessToken(stored);
  const results = await Promise.allSettled(shown.map(async calendar => {
    const events: GoogleEventInfo[] = [];
    let pageToken = "";
    for (let page = 0; page < MAX_PAGES; page++) {
      const query = new URLSearchParams({ singleEvents: "true", orderBy: "startTime", showDeleted: "false", maxResults: "500", timeMin, timeMax });
      if (pageToken) query.set("pageToken", pageToken);
      const data = await api<{ items?: RemoteEvent[]; nextPageToken?: string }>(stored, `${eventsPath(calendar.calendarId)}?${query}`);
      for (const item of data.items ?? []) if (item.status !== "cancelled") events.push(toEvent(item, calendar, timezone));
      if (!data.nextPageToken) break;
      pageToken = data.nextPageToken;
    }
    return events;
  }));
  const failed = results.filter((result): result is PromiseRejectedResult => result.status === "rejected");
  // One calendar Folio may not read never hides the others; if none could be read, that is said.
  if (failed.length === results.length) throw failed[0].reason;
  return results
    .flatMap(result => (result.status === "fulfilled" ? result.value : []))
    .sort((a, b) => (a.startAt ?? "").localeCompare(b.startAt ?? ""));
}

async function listEvents(url: URL): Promise<Response> {
  const stored = await readStored();
  if (!stored) return ok({ connected: false, events: [] });
  const from = url.searchParams.get("from") ?? "";
  const to = url.searchParams.get("to") ?? "";
  if (!DAY.test(from) || !DAY.test(to) || from > to) return problem("Provide a valid from/to date range.", 400);
  const events = await readRange(stored, from, to);
  return ok({ connected: true, needsReauth: Boolean(stored.connectionError), events, lastSync: stored.lastSync });
}

/** The events Folio AI is shown. Null when Google Calendar is not connected. */
export async function localContextEvents(from: string, to: string): Promise<ContextEvent[] | null> {
  const stored = await readStored();
  if (!stored || stored.connectionError) return null;
  return readRange(stored, from, to);
}

async function connected(): Promise<Stored> {
  const stored = await readStored();
  if (!stored) throw new AIRequestError(NOT_CONNECTED, 400, "google_not_connected");
  if (stored.connectionError) throw new AIRequestError(stored.connectionError, 401, "reconnect_google");
  return stored;
}

function mustWrite(stored: Stored): void {
  if (!stored.writeEnabled || !canWriteWith(stored.scopes)) throw new AIRequestError(READ_ONLY, 403, "google_read_only");
}

function checkTimes(allDay: boolean, start: string, end: string): void {
  const good = allDay ? DAY.test(start) && DAY.test(end) && end >= start : RFC3339.test(start) && RFC3339.test(end) && new Date(end) > new Date(start);
  if (!good) throw new AIRequestError(allDay ? "For an all-day event, provide a start and end date." : "Provide a valid start and end time, with the end after the start.", 400, "invalid_event");
}

function checkTitle(title: string): void {
  if (!title || title.length > 300) throw new AIRequestError("Give the event a title (1–300 characters).", 400, "invalid_event");
}

/** Creates an event. Returns it in the shape the screens use. */
export async function createLocalEvent(body: Record<string, unknown>): Promise<GoogleEventInfo> {
  const stored = await connected();
  mustWrite(stored);
  const title = typeof body.title === "string" ? body.title.trim() : "";
  checkTitle(title);
  const allDay = body.allDay === true;
  const start = typeof body.start === "string" ? body.start : "";
  let end = typeof body.end === "string" ? body.end : "";
  checkTimes(allDay, start, end);
  // Google counts the day after the last day as the end of an all-day event.
  if (allDay && end <= start) end = shiftDateKey(start, 1);
  const calendar = findCalendar(stored, typeof body.calendarId === "string" && body.calendarId ? body.calendarId : "primary");
  const timezone = await personTimezone();
  const draft = buildEventBody({
    summary: title,
    description: typeof body.description === "string" ? body.description.slice(0, 8000) : "",
    location: typeof body.location === "string" ? body.location.slice(0, 500) : "",
    start,
    end,
    allDay,
    timeZone: typeof body.timeZone === "string" && body.timeZone ? body.timeZone : timezone,
    createdByFolioAI: body.source === "folio-ai",
    taskId: typeof body.taskId === "string" && UUID.test(body.taskId) ? body.taskId : null,
  });
  const created = await api<RemoteEvent>(stored, eventsPath(calendar.calendarId), { method: "POST", body: JSON.stringify(draft) });
  return toEvent(created, calendar, timezone);
}

function target(stored: Stored, id: string) {
  const parsed = parseId(id);
  if (!parsed) throw new AIRequestError("That event isn’t in your calendar.", 404, "event_unknown");
  return { calendar: findCalendar(stored, parsed.calendarId), eventId: parsed.eventId };
}

async function readEvent(id: string): Promise<GoogleEventInfo> {
  const stored = await connected();
  const { calendar, eventId } = target(stored, id);
  const remote = await api<RemoteEvent>(stored, eventsPath(calendar.calendarId, eventId));
  if (remote.status === "cancelled") throw new AIRequestError("That calendar event is no longer available.", 404, "event_gone");
  return toEvent(remote, calendar, await personTimezone());
}

export async function updateLocalEvent(id: string, body: Record<string, unknown>): Promise<GoogleEventInfo> {
  const stored = await connected();
  mustWrite(stored);
  const { calendar, eventId } = target(stored, id);
  const before = await api<RemoteEvent>(stored, eventsPath(calendar.calendarId, eventId));
  const title = typeof body.title === "string" ? body.title.trim() : before.summary ?? "";
  checkTitle(title);
  const wasAllDay = Boolean(before.start?.date);
  const allDay = body.allDay === undefined ? wasAllDay : body.allDay === true;
  const start = typeof body.start === "string" ? body.start : before.start?.date ?? before.start?.dateTime ?? "";
  let end = typeof body.end === "string" ? body.end : before.end?.date ?? before.end?.dateTime ?? "";
  checkTimes(allDay, start, end);
  if (allDay && end <= start) end = shiftDateKey(start, 1);
  const timezone = await personTimezone();
  const zone = typeof body.timeZone === "string" && body.timeZone ? body.timeZone : before.start?.timeZone ?? timezone;
  // The unused half is cleared explicitly, so an event can change between timed and all-day.
  const moment = (value: string) => (allDay ? { date: value, dateTime: null, timeZone: null } : { dateTime: value, timeZone: zone, date: null });
  const patch = {
    summary: title,
    ...(typeof body.description === "string" ? { description: body.description.slice(0, 8000) } : {}),
    ...(typeof body.location === "string" ? { location: body.location.slice(0, 500) } : {}),
    start: moment(start),
    end: moment(end),
  };
  const updated = await api<RemoteEvent>(stored, eventsPath(calendar.calendarId, eventId), { method: "PATCH", body: JSON.stringify(patch) });
  return toEvent(updated, calendar, timezone);
}

/** Deletes an event. One that is already gone counts as deleted. */
export async function deleteLocalEvent(id: string): Promise<{ deleted: true; alreadyGone?: boolean }> {
  const stored = await connected();
  mustWrite(stored);
  const { calendar, eventId } = target(stored, id);
  try {
    await api<undefined>(stored, eventsPath(calendar.calendarId, eventId), { method: "DELETE" });
  } catch (error) {
    if (error instanceof AIRequestError && error.code === "event_gone") return { deleted: true, alreadyGone: true };
    throw error;
  }
  return { deleted: true };
}

/* ------------------------------------------------------------------ */
/* calendar list and settings                                           */
/* ------------------------------------------------------------------ */

async function refreshCalendars(): Promise<Stored> {
  const stored = await connected();
  const calendars = await fetchCalendars(null, stored);
  const next: Stored = { ...stored, calendars, lastSync: { at: new Date().toISOString(), status: "ok", detail: { message: "Google Calendar is up to date." } }, connectionError: null };
  await writeStored(next);
  return next;
}

async function changeCalendars(body: Record<string, unknown>): Promise<Response> {
  const stored = await connected();
  if (typeof body.visible === "boolean" && typeof body.calendarId === "string") {
    const visible = body.visible;
    const found = stored.calendars.find(calendar => calendar.calendarId === body.calendarId);
    if (!found) return problem("That calendar isn’t in your list.", 404);
    await writeStored({ ...stored, calendars: stored.calendars.map(calendar => (calendar === found ? { ...calendar, visible, selected: visible } : calendar)) });
    return ok({ calendar: { calendarId: found.calendarId, visible, selected: visible } });
  }
  if (typeof body.writeEnabled === "boolean") {
    if (body.writeEnabled && !canWriteWith(stored.scopes)) {
      return ok({ error: "Folio needs event write permission before it can create events. Reconnect to grant it.", upgradeRequired: true }, 409);
    }
    await writeStored({ ...stored, writeEnabled: body.writeEnabled });
    return ok({ writeEnabled: body.writeEnabled, canWrite: body.writeEnabled });
  }
  return problem("Nothing to update.", 400);
}

/* ------------------------------------------------------------------ */
/* requests                                                             */
/* ------------------------------------------------------------------ */

/** Answers /api/integrations/google… on this computer. `subpath` is what follows that. */
export async function handleLocalCalendar(method: string, subpath: string, url: URL, request: Request): Promise<Response> {
  if (subpath === "") {
    if (method === "GET") return status();
    if (method === "DELETE") {
      if (!await removeLocalCalendar()) return problem("Folio could not remove your Google key from this computer’s password store. Unlock your password store and try again.", 500, "key_not_removed");
      return ok({ disconnected: true });
    }
  }
  if (subpath === "/connect-link" && method === "POST") return connectLink(await readBody(request, 1_024));
  if (subpath === "/calendars") {
    if (method === "GET" || method === "POST") {
      const next = await refreshCalendars();
      return ok({ calendars: next.calendars, total: next.calendars.length, writeEnabled: next.writeEnabled, canWrite: next.writeEnabled && canWriteWith(next.scopes) });
    }
    if (method === "PATCH") return changeCalendars(await readBody(request, 4_096));
  }
  if (subpath === "/sync" && method === "POST") {
    const next = await refreshCalendars();
    return ok({ summary: { status: "ok", added: 0, updated: 0, removed: 0, message: next.lastSync.detail?.message, syncedAt: next.lastSync.at } });
  }
  if (subpath === "/events") {
    if (method === "GET") return listEvents(url);
    if (method === "POST") return ok({ event: await createLocalEvent(await readBody(request, 40_000)) }, 201);
  }
  const single = /^\/events\/([^/]+)$/.exec(subpath);
  if (single) {
    const id = decodeURIComponent(single[1]);
    if (method === "GET") return ok({ event: await readEvent(id) });
    if (method === "PATCH") return ok({ event: await updateLocalEvent(id, await readBody(request, 40_000)) });
    if (method === "DELETE") return ok(await deleteLocalEvent(id));
  }
  return problem("This is not available for local users. It needs a Folio account.", 404, "needs_account");
}
