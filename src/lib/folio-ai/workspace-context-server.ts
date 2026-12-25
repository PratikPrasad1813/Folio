/**
 * Server side: loads a signed-in person's workspace from the database and writes it up for the
 * model (see workspace-context.ts for the writing itself). The desktop app's local user has no
 * database here, so it builds the same text from the data on the computer.
 */
import {
  formatWorkspaceContext,
  WORKSPACE_CONTEXT_BUDGET_CHARACTERS,
  zonedClock,
  shiftDay,
  type ContextEvent,
  type ContextIdea,
  type ContextMilestone,
  type ContextProject,
  type ContextSubtask,
  type ContextTask,
} from "@/lib/folio-ai/workspace-context";
import type { CalendarAccess } from "@/lib/folio-ai/types";

/** Loads the person's workspace and writes it up. Never throws: if something cannot be read, that part is left out. */
export async function buildWorkspaceContext(user: { id: string; name: string }, budget = WORKSPACE_CONTEXT_BUDGET_CHARACTERS, calendarAccess: CalendarAccess = "off"): Promise<string> {
  const [{ loadWorkspaceData }, { getOrCreatePreferences }] = await Promise.all([
    import("@/lib/workspace-service"),
    import("@/lib/reminder-processor"),
  ]);
  const workspace = await loadWorkspaceData(user.id);
  const now = new Date();
  const timezone = workspace.timezone || "UTC";
  const today = zonedClock(now, timezone).date;

  let calendar: ContextEvent[] | null = null;
  try {
    // Events are not even read unless the person allows Folio AI to see them.
    const { loadAccount, readEvents } = await import("@/lib/calendar-sync");
    if (calendarAccess !== "off" && await loadAccount(user.id)) calendar = (await readEvents(user.id, today, shiftDay(today, 7))) as unknown as ContextEvent[];
  } catch {
    calendar = null;
  }
  let defaultReminderTiming: string | undefined;
  try {
    defaultReminderTiming = (await getOrCreatePreferences(user.id)).defaultReminderTiming;
  } catch {
    defaultReminderTiming = undefined;
  }

  return formatWorkspaceContext({
    userName: (user.name || "").trim().split(/\s+/)[0] ?? "",
    now,
    timezone,
    projects: workspace.projects as unknown as ContextProject[],
    tasks: workspace.tasks as unknown as ContextTask[],
    subtasks: workspace.subtasks as unknown as ContextSubtask[],
    milestones: workspace.milestones as unknown as ContextMilestone[],
    ideas: workspace.ideas as unknown as ContextIdea[],
    calendar,
    calendarAccess,
    defaultReminderTiming,
  }, budget);
}
