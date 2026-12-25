/**
 * Runs an approved Folio AI plan for a signed-in person (the website, and the desktop app signed in
 * to an account).
 *
 * Everything happens inside this server, straight on the database, for the person who is signed in.
 * (It used to call the server's own web address. On hosts like Render and Vercel that address is
 * internal, so every plan ended with "fetch failed".)
 *
 * The steps themselves live in action-runner.ts, which the desktop app also uses for a local user.
 * This file only knows how to reach the database, Google Calendar and the reminders.
 */
import { DATABASE_UNAVAILABLE_USER_MESSAGE } from "@/db";
import { databaseOutage } from "@/lib/api-errors";
import { ACTION_BY_ID, type AIActionDefinition } from "@/lib/folio-ai/actions";
import { ActionExecutionError, plainFailure as runnerFailure, plural, runActionPlan, type ActionBackend, type Row } from "@/lib/folio-ai/action-runner";
import type { AIActionResult } from "@/lib/folio-ai/types";
import { loadWorkspaceData, runWorkspaceMutation, workspaceErrorResult, type Method } from "@/lib/workspace-service";
import { globalSearch } from "@/lib/search-service";
import { SearchInputError } from "@/lib/search-types";
import { processUserReminders, removeTaskReminder, rowToTaskReminder, upsertTaskReminder } from "@/lib/reminder-processor";
import { db } from "@/db";
import { notificationPreferences, taskReminders } from "@/db/schema";
import { eq } from "drizzle-orm";
import { CALENDAR_ACTION_IDS } from "@/lib/folio-ai/calendar-access";
import { runCalendarAction, type CalendarBackend } from "@/lib/folio-ai/calendar-steps";
import { getAIPreferences } from "@/lib/folio-ai/preferences";
import { forwardedSignIn } from "@/lib/request-origin";
import type { CalendarAccess } from "@/lib/folio-ai/types";

type User = { id: string };

/** The plain-English sentence for a failure the person can act on, or null for an unexpected one. */
function explain(error: unknown): string | null {
  const known = workspaceErrorResult(error);
  if (known) return String(known.body.error);
  if (error instanceof SearchInputError) return error.message;
  if (databaseOutage(error)) return DATABASE_UNAVAILABLE_USER_MESSAGE;
  return null;
}

function backendFor(): Pick<ActionBackend, "explain"> {
  return { explain };
}

interface Context {
  userId: string;
  request: Request;
  /** What Folio AI may do with the calendar, and the person's timezone. Read once per plan, when first needed. */
  calendar(): Promise<{ access: CalendarAccess; timezone: string }>;
}

async function readCalendarSettings(userId: string): Promise<{ access: CalendarAccess; timezone: string }> {
  try {
    const [{ preferences }, [regional]] = await Promise.all([
      getAIPreferences(userId),
      db.select({ timezone: notificationPreferences.timezone }).from(notificationPreferences).where(eq(notificationPreferences.userId, userId)).limit(1),
    ]);
    return { access: preferences.calendarAccess, timezone: regional?.timezone || "UTC" };
  } catch (error) {
    // Without knowing what was allowed, nothing is done to the calendar.
    throw plainFailure(backendFor(), error);
  }
}

const plainFailure = (backend: Pick<ActionBackend, "explain">, error: unknown): ActionExecutionError => runnerFailure(backend, error);

/* ------------------------------------------------------------------ */
/* Calendar and reminders                                              */
/* ------------------------------------------------------------------ */

/**
 * The Google Calendar routes are called inside this server as ordinary functions, carrying the
 * same sign-in the person used (cookie on the web, Bearer token on the desktop app).
 */
async function callCalendarRoute(ctx: Context, method: "GET" | "POST" | "PATCH" | "DELETE", eventId: string | null, search: string, body?: unknown): Promise<Row> {
  // Where the request came from travels with it: without that, the route refuses a change made from the website.
  const headers: Record<string, string> = { "content-type": "application/json", ...forwardedSignIn(ctx.request) };
  const url = `http://folio.internal/api/integrations/google/events${eventId ? `/${encodeURIComponent(eventId)}` : ""}${search}`;
  const forward = new Request(url, { method, headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  let response: Response;
  try {
    if (eventId) {
      const route = await import("@/app/api/integrations/google/events/[id]/route");
      const context = { params: Promise.resolve({ id: eventId }) };
      response = method === "PATCH" ? await route.PATCH(forward, context) : method === "DELETE" ? await route.DELETE(forward, context) : await route.GET(forward, context);
    } else {
      const route = await import("@/app/api/integrations/google/events/route");
      response = method === "POST" ? await route.POST(forward) : await route.GET(forward);
    }
  } catch (error) {
    throw plainFailure(backendFor(), error);
  }
  const data = (await response.json().catch(() => ({}))) as Row;
  if (!response.ok) throw new ActionExecutionError(String(data.error ?? "Google Calendar couldn’t do that just now."));
  return data;
}

/** The calendar as this server reaches it: through its own Google Calendar routes. */
function serverCalendar(ctx: Context): CalendarBackend {
  return {
    async list(from, to) {
      const data = await callCalendarRoute(ctx, "GET", null, `?from=${from}&to=${to}`);
      return { connected: data.connected !== false, events: (Array.isArray(data.events) ? data.events : []) as Row[] };
    },
    async create(params) {
      return ((await callCalendarRoute(ctx, "POST", null, "", params)).event ?? {}) as Row;
    },
    async update(eventId, params) {
      return ((await callCalendarRoute(ctx, "PATCH", eventId, "", params)).event ?? {}) as Row;
    },
    async remove(eventId) {
      await callCalendarRoute(ctx, "DELETE", eventId, "");
    },
  };
}

async function runReminderStep(ctx: Context, action: AIActionDefinition, params: Row): Promise<AIActionResult> {
  try {
    switch (action.id) {
      case "list_reminders": {
        const rows = await db.select().from(taskReminders).where(eq(taskReminders.userId, ctx.userId));
        const reminders = rows.map(rowToTaskReminder);
        return { actionId: action.id, ok: true, summary: `Found ${plural(reminders.length, "task reminder")}.`, result: reminders };
      }
      case "create_reminder":
      case "cancel_reminder": {
        const reminder = await upsertTaskReminder(ctx.userId, {
          taskId: String(params.taskId),
          enabled: params.enabled !== false,
          timing: typeof params.timing === "string" ? params.timing : "1h_before",
          dueTime: typeof params.dueTime === "string" ? params.dueTime : null,
          customLocal: typeof params.customLocal === "string" ? params.customLocal : null,
        });
        return { actionId: action.id, ok: true, summary: params.enabled === false ? "Reminder turned off." : "Reminder saved.", result: { id: reminder.id } };
      }
      case "delete_reminder": {
        await removeTaskReminder(ctx.userId, String(params.taskId));
        return { actionId: action.id, ok: true, summary: "Reminder removed.", result: { deleted: true } };
      }
      default:
        throw new ActionExecutionError(`“${action.id}” is not something Folio AI can do yet.`);
    }
  } catch (error) {
    // The reminder code words its own problems for people ("That task is not in your workspace.").
    if (error instanceof Error && /workspace|task/i.test(error.message) && !databaseOutage(error)) throw new ActionExecutionError(error.message);
    throw plainFailure(backendFor(), error);
  }
}

const CALENDAR_ACTIONS = new Set<string>(CALENDAR_ACTION_IDS);
const REMINDER_ACTIONS = new Set(["list_reminders", "create_reminder", "cancel_reminder", "delete_reminder"]);

export async function executeAIActions(
  user: User,
  actions: { id: string; params: Record<string, unknown> }[],
  request: Request,
): Promise<AIActionResult[]> {
  let calendarSettings: ReturnType<typeof readCalendarSettings> | null = null;
  const ctx: Context = { userId: user.id, request, calendar: () => (calendarSettings ??= readCalendarSettings(user.id)) };
  const backend: ActionBackend = {
    async mutate(method, body) {
      return runWorkspaceMutation(user.id, method as Method, body, { deferReminders: true });
    },
    async loadWorkspace() {
      return loadWorkspaceData(user.id);
    },
    async search(query, scope) {
      return globalSearch(user.id, query, scope as Parameters<typeof globalSearch>[2], 8);
    },
    explain,
    async extraStep(action, params) {
      if (CALENDAR_ACTIONS.has(action.id)) return runCalendarAction(action, params, await ctx.calendar(), serverCalendar(ctx));
      if (REMINDER_ACTIONS.has(action.id)) return runReminderStep(ctx, action, params);
      return null;
    },
    async afterPlan() {
      // Reminders are checked once, after the whole plan, instead of after every single change.
      await processUserReminders(user.id);
    },
  };
  return runActionPlan(backend, actions);
}
