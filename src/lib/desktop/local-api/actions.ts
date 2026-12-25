/**
 * Running an approved Folio AI plan on this computer, for a local user.
 *
 * The same plan runner that Folio's server uses (src/lib/folio-ai/action-runner.ts) is used here; only the place the
 * changes are written differs: the local database. Calendar steps go from this computer straight to Google (when the
 * person connected it and allowed Folio AI to use it). Reminder steps need a Folio account, and say so.
 */
import { ACTION_BY_ID, ActionValidationError, validateActionPlan, type AIActionDefinition } from "@/lib/folio-ai/actions";
import { ActionExecutionError, runActionPlan, type ActionBackend, type WorkspaceMethod } from "@/lib/folio-ai/action-runner";
import { desktopBulkTasks, desktopConvertIdea, desktopMutate, loadDesktopWorkspace } from "@/lib/desktop/desktop-workspace";
import { searchLocalWorkspace } from "@/lib/desktop/local-search";
import { readAIPreferences } from "@/lib/desktop/local-api/ai-preferences";
import { createLocalEvent, deleteLocalEvent, localContextEvents, updateLocalEvent } from "@/lib/desktop/local-api/calendar";
import { CALENDAR_ACTION_IDS } from "@/lib/folio-ai/calendar-access";
import { runCalendarAction, type CalendarBackend } from "@/lib/folio-ai/calendar-steps";
import { AIRequestError } from "@/lib/folio-ai/errors";
import { readLocalUser } from "@/lib/desktop/local-user";
import type { Resource } from "@/lib/types";
import type { AIActionResult } from "@/lib/folio-ai/types";
import { ok, problem, readBody } from "@/lib/desktop/local-api/respond";

const RESOURCES: Resource[] = ["projects", "tasks", "milestones", "subtasks", "ideas"];
const NEEDS_ACCOUNT = new Set(["list_reminders", "create_reminder", "cancel_reminder", "delete_reminder"]);
const CALENDAR_ACTIONS = new Set<string>(CALENDAR_ACTION_IDS);

/** The words for a step this computer cannot do without a Folio account. */
const NEEDS_ACCOUNT_MESSAGE = "Reminders need a Folio account. You are using Folio on this computer only, so this step was skipped.";

type Row = Record<string, unknown>;

/** The calendar as this computer reaches it: directly at Google. */
const localCalendar: CalendarBackend = {
  async list(from, to) {
    const events = await localContextEvents(from, to);
    return { connected: events !== null, events: (events ?? []) as unknown as Row[] };
  },
  create: async params => (await createLocalEvent(params)) as unknown as Row,
  update: async (eventId, params) => (await updateLocalEvent(eventId, params)) as unknown as Row,
  async remove(eventId) {
    await deleteLocalEvent(eventId);
  },
};

async function runLocalCalendarStep(action: AIActionDefinition, params: Row): Promise<AIActionResult> {
  const [preferences, user] = await Promise.all([readAIPreferences(), readLocalUser()]);
  try {
    return await runCalendarAction(action, params, { access: preferences.calendarAccess, timezone: user?.timezone || "UTC" }, localCalendar);
  } catch (error) {
    // Google's problems are already worded for people.
    if (error instanceof AIRequestError) throw new ActionExecutionError(error.message);
    throw error;
  }
}

async function mutate(method: WorkspaceMethod, body: Row): Promise<{ status: number; body: Row }> {
  const kind = body.kind as Resource;
  if (!RESOURCES.includes(kind)) return { status: 400, body: { error: "Folio AI asked for something it can't change." } };
  const data = (body.data ?? {}) as Row;
  const id = typeof body.id === "string" ? body.id : undefined;

  // The same checks the server makes, so a plan cannot point at something that is not here.
  const workspace = await loadDesktopWorkspace();
  const projects = new Set((workspace?.projects ?? []).map(project => project.id));
  if (typeof data.projectId === "string" && data.projectId && !projects.has(data.projectId)) {
    return { status: 404, body: { error: "That project was not found in your workspace." } };
  }

  if (Array.isArray(body.ids)) {
    const ids = body.ids.filter((entry): entry is string => typeof entry === "string");
    const result = await desktopBulkTasks(ids, method === "DELETE" ? "delete" : data);
    return { status: 200, body: { ...result } };
  }

  if (kind === "ideas" && body.action === "convert") {
    const idea = workspace?.ideas.find(entry => entry.id === id);
    if (!idea) return { status: 404, body: { error: "This item was not found in your workspace." } };
    return { status: 201, body: { ...(await desktopConvertIdea(idea)) } };
  }

  const result = await desktopMutate(kind, method, data, id);
  return { status: method === "POST" ? 201 : 200, body: { ...result } };
}

const backend: ActionBackend = {
  mutate,
  async loadWorkspace() {
    const data = await loadDesktopWorkspace();
    const user = await readLocalUser();
    return { projects: data?.projects ?? [], tasks: data?.tasks ?? [], timezone: user?.timezone || "UTC" };
  },
  async search(query, scope) {
    const data = await loadDesktopWorkspace();
    if (!data) return { query, groups: [] };
    return searchLocalWorkspace(data, query, scope as Parameters<typeof searchLocalWorkspace>[2], 8);
  },
  explain(error) {
    // A change the person's own data rejected (an item that is gone, a value that is not allowed).
    if (error instanceof Error && /not found in your workspace|not in your workspace|still syncing/i.test(error.message)) return error.message;
    return null;
  },
  async extraStep(action: AIActionDefinition, params: Row): Promise<AIActionResult | null> {
    if (CALENDAR_ACTIONS.has(action.id)) return runLocalCalendarStep(action, params);
    if (NEEDS_ACCOUNT.has(action.id)) throw new ActionExecutionError(NEEDS_ACCOUNT_MESSAGE);
    return null;
  },
};

/** POST /api/ai/actions for a local user: the same checks and the same answers as the server's. */
export async function handleActions(request: Request): Promise<Response> {
  const body = await readBody(request, 200_000);
  if (Object.keys(body).some(key => !["actions", "confirm", "rationale"].includes(key))) {
    return problem("Only validated action plans are accepted. Prompts stay in your browser.", 400);
  }
  let actions: { id: string; params: Record<string, unknown> }[];
  try {
    actions = validateActionPlan(body.actions);
  } catch (error) {
    return problem(error instanceof ActionValidationError ? error.message : "The action plan could not be validated.", 400);
  }
  const needsConfirmation = actions.some(entry => ACTION_BY_ID[entry.id]?.confirmation !== "none");
  if (needsConfirmation && body.confirm !== true) {
    return ok({
      requiresConfirmation: true,
      actions: actions.map(entry => ({ id: entry.id, label: ACTION_BY_ID[entry.id].label, confirmation: ACTION_BY_ID[entry.id].confirmation, params: entry.params })),
    }, 409);
  }
  return ok({ results: await runActionPlan(backend, actions) });
}
