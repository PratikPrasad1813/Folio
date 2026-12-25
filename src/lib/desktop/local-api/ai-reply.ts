/**
 * Writing a Folio AI reply on this computer.
 *
 * The very same reply code Folio's server runs (src/lib/folio-ai/reply-stream.ts) runs here, and the request goes from
 * this computer straight to the AI provider (or to Folio AI, which runs on this computer). The answer has the same
 * shape as the server's, so the chat does not know the difference. Nothing is sent to Folio.
 *
 * Two people use this: a local user (no account), and someone signed in to an account who has switched on Folio AI
 * on this computer (see ondevice-overlay.ts). They differ only in where the task, the settings and the name come from,
 * which is what `ReplyDeps` says.
 */
import { FOLIO_AI_CONFIG } from "@/lib/folio-ai/config";
import { AIRequestError } from "@/lib/folio-ai/errors";
import { markGenerationDone, markGenerationLive } from "@/lib/folio-ai/live-generations";
import { readThinking } from "@/lib/folio-ai/model-info";
import { buildOperatingManual } from "@/lib/folio-ai/operating-manual";
import { buildOnDeviceManual, ONDEVICE_LIMITS, ondeviceBudget } from "@/lib/folio-ai/ondevice-manual";
import { isOnDeviceProviderId } from "@/lib/folio-ai/provider-catalog";
import { prepareReplyMessages, readConversation } from "@/lib/folio-ai/reply-input";
import { runReply } from "@/lib/folio-ai/reply-stream";
import type { BYOKConfig } from "@/lib/folio-ai/byok-service";
import type { AIPreferences, CalendarAccess } from "@/lib/folio-ai/types";
import { formatWorkspaceContext, shiftDay, zonedClock, type ContextEvent, type ContextIdea, type ContextMilestone, type ContextProject, type ContextSubtask, type ContextTask } from "@/lib/folio-ai/workspace-context";
import { loadDesktopWorkspace } from "@/lib/desktop/desktop-workspace";
import { readLocalUser } from "@/lib/desktop/local-user";
import { readAIPreferences } from "@/lib/desktop/local-api/ai-preferences";
import { loadConfig } from "@/lib/desktop/local-api/ai-keys";
import { claimProviderRequest, getTask, touchTask } from "@/lib/desktop/local-api/ai-store";
import { loadLocalSearchConfig } from "@/lib/desktop/local-api/search-key";
import { localContextEvents } from "@/lib/desktop/local-api/calendar";
import { runSearchForModel, type SearchConfig } from "@/lib/folio-ai/web-search";
import { readBody } from "@/lib/desktop/local-api/respond";

const TASK_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_BODY_BYTES = 4_400_000;
const SNAPSHOT_UNAVAILABLE = "## Workspace snapshot\nThe workspace could not be read just now, so you cannot see the person's projects or tasks in this reply. Say so if the answer depends on them, and do not guess ids.";
/** Told to the model so it does not promise what this computer cannot do without an account. */
export const LOCAL_NOTE = "## This person uses Folio on this computer only\nThey have no Folio account, so reminders are not available. Do not plan reminder actions; if they ask for one, say that it needs a Folio account.";
/** A model on this computer is slower than a cloud one, so it is given longer, and a smaller room to write in. */
const ONDEVICE_FIRST_WORD_MS = 300_000;
const ONDEVICE_OVERALL_MS = 1_200_000;

export interface Person { name: string; timezone: string }

/** What differs between the people this reply is written for. */
export interface ReplyDeps {
  getConfig: () => Promise<BYOKConfig | null>;
  /** Checks that the task may be used and marks it as started. Throws a plain AIRequestError when it may not. */
  startTask: (taskId: string) => Promise<void>;
  /** The task is still being worked on. */
  touch: (taskId: string) => void;
  preferences: () => Promise<Partial<AIPreferences> | undefined>;
  person: () => Promise<Person | null>;
  /** The search key kept on this computer, when the person saved one: then Folio AI may look things up on the web. */
  search: () => Promise<SearchConfig | null>;
  /** The calendar events between two days, or null when Google Calendar is not connected. */
  events: (from: string, to: string) => Promise<ContextEvent[] | null>;
  /** A closing paragraph for the instructions (what this person cannot do). */
  note: string;
}

/** How much of a search the small on-computer models are shown: they can only read a little at once. */
const ONDEVICE_SEARCH_CHARACTERS = { "folio-ai": 2_800, "folio-ai-lite": 1_500 } as const;

async function snapshot(person: Person | null, calendarAccess: CalendarAccess, events: ReplyDeps["events"], budget?: number): Promise<{ text: string; today: string }> {
  const timezone = person?.timezone || "UTC";
  const now = new Date();
  const clock = zonedClock(now, timezone);
  try {
    const data = await loadDesktopWorkspace();
    if (!data) return { text: SNAPSHOT_UNAVAILABLE, today: clock.date };
    // Events are not even read unless the person allows Folio AI to see them. A calendar that cannot be read never stops a reply.
    let calendar: ContextEvent[] | null = null;
    let calendarUnreadable = false;
    if (calendarAccess !== "off") {
      try {
        calendar = await events(clock.date, shiftDay(clock.date, 7));
      } catch (error) {
        calendarUnreadable = true;
        console.warn("[folio-ai] could not read the calendar for the snapshot:", error instanceof Error ? error.message : error);
      }
    }
    const text = formatWorkspaceContext({
      userName: (person?.name || "").trim().split(/\s+/)[0] ?? "",
      now,
      timezone,
      projects: data.projects as unknown as ContextProject[],
      tasks: data.tasks as unknown as ContextTask[],
      subtasks: data.subtasks as unknown as ContextSubtask[],
      milestones: data.milestones as unknown as ContextMilestone[],
      ideas: data.ideas as unknown as ContextIdea[],
      calendar,
      calendarAccess,
      calendarUnreadable,
    }, budget);
    return { text: `## Workspace snapshot (read at ${now.toISOString()})\n${text}`, today: clock.date };
  } catch (error) {
    console.warn("[folio-ai] could not read the workspace for the snapshot:", error instanceof Error ? error.message : error);
    return { text: SNAPSHOT_UNAVAILABLE, today: clock.date };
  }
}

/** The text of the person's last message, without the note about attached files. */
function lastRequest(history: { role: string; content: string }[]): string {
  for (let index = history.length - 1; index >= 0; index--) if (history[index].role === "user") return history[index].content;
  return "";
}

/** POST /api/ai/generate answered on this computer. Streams the same events the server does. */
export async function generateReply(request: Request, deps: ReplyDeps): Promise<Response> {
  const body = await readBody(request, MAX_BODY_BYTES);
  if (typeof body.taskId !== "string" || !TASK_ID.test(body.taskId)) {
    throw new AIRequestError("An active Folio AI task is required.", 400, "task_required");
  }
  const taskId = body.taskId;
  const history = readConversation(body.messages);
  const resuming = body.resume === true;
  const thinking = readThinking(body.thinking);

  const config = await deps.getConfig();
  if (!config) throw new AIRequestError("Please add your API key in AI Settings.", 400, "api_key_required");
  await deps.startTask(taskId);

  const preferences = await deps.preferences().catch(() => undefined);
  const person = await deps.person().catch(() => null);
  // Only a reply that is being written fresh may search: a reply carried on after a cut cannot.
  const searchConfig = resuming ? null : await deps.search().catch(() => null);
  // If the settings cannot be read, the calendar stays closed.
  const calendarAccess = preferences?.calendarAccess ?? "off";
  const onDevice = isOnDeviceProviderId(config.provider) ? config.provider : null;
  let system: string;
  let budget: ReturnType<typeof ondeviceBudget> | null = null;
  if (onDevice) {
    // A message with a file leaves less room for the rest, so the file gets most of the memory.
    budget = ondeviceBudget(onDevice, history.some(message => message.attachments?.some(file => file.kind === "text")));
    const seen = await snapshot(person, calendarAccess, deps.events, budget.snapshotChars);
    system = `${buildOnDeviceManual({ model: onDevice, request: lastRequest(history), today: seen.today, prefs: preferences, searchOn: searchConfig !== null, calendar: calendarAccess })}\n\n${seen.text}\n\n${deps.note}`;
  } else {
    system = `${buildOperatingManual(preferences, { search: searchConfig !== null, calendar: calendarAccess })}\n\n${(await snapshot(person, calendarAccess, deps.events)).text}\n\n${deps.note}`;
  }
  const limits = onDevice ? ONDEVICE_LIMITS[onDevice] : null;
  const messages = prepareReplyMessages(history, system, limits && budget ? { maxInputTokens: limits.contextTokens - limits.outputTokens, historyCharacters: budget.historyChars } : undefined);

  const controller = new AbortController();
  const abortUpstream = () => controller.abort(request.signal.reason);
  request.signal.addEventListener("abort", abortUpstream, { once: true });

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(streamController) {
      const send = (payload: Record<string, unknown>) => {
        try {
          streamController.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        } catch {
          // The page stopped listening (the person pressed Stop, or left); there is nobody to tell.
        }
      };
      // While this reply is being written, the task checker never calls it stopped.
      markGenerationLive(taskId);
      const checkIn = () => { try { deps.touch(taskId); } catch { /* the next check-in tries again */ } };
      checkIn();
      const keepAlive = setInterval(checkIn, FOLIO_AI_CONFIG.serverHeartbeatIntervalMilliseconds);
      try {
        await runReply({
          config, messages, thinking, resuming, controller,
          firstTokenTimeoutMs: onDevice ? ONDEVICE_FIRST_WORD_MS : FOLIO_AI_CONFIG.firstTokenTimeoutMilliseconds,
          ...(limits ? { maxOutputTokens: limits.outputTokens, overallLimitMs: ONDEVICE_OVERALL_MS } : {}),
          taskId, send,
          search: searchConfig ? (query, signal) => runSearchForModel(searchConfig, query, signal, onDevice ? ONDEVICE_SEARCH_CHARACTERS[onDevice] : undefined) : undefined,
        });
        try { streamController.close(); } catch { /* already closed */ }
      } finally {
        clearInterval(keepAlive);
        markGenerationDone(taskId);
        request.signal.removeEventListener("abort", abortUpstream);
      }
    },
    cancel(reason) {
      controller.abort(reason);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/** POST /api/ai/generate for a local user. */
export function handleGenerate(request: Request, userId: string): Promise<Response> {
  return generateReply(request, {
    getConfig: () => loadConfig(),
    startTask: async taskId => {
      const task = await getTask(userId, taskId);
      if (!task || (task.status !== "running" && task.status !== "queued")) {
        throw new AIRequestError("This Folio AI task is no longer active. Start a new message and try again.", 409, "task_not_active");
      }
      if (!await claimProviderRequest(userId, task.id)) {
        throw new AIRequestError("This task has already started an AI request. Start a new message to retry.", 409, "request_already_started");
      }
    },
    touch: taskId => { touchTask(userId, taskId).catch(() => undefined); },
    preferences: () => readAIPreferences(),
    person: async () => {
      const user = await readLocalUser();
      return user ? { name: user.name, timezone: user.timezone || "UTC" } : null;
    },
    search: loadLocalSearchConfig,
    events: localContextEvents,
    note: LOCAL_NOTE,
  });
}
