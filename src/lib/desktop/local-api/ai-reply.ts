/**
 * Writing a Folio AI reply on this computer, for a local user.
 *
 * The very same reply code Folio's server runs (src/lib/folio-ai/reply-stream.ts) runs here, and the request goes from
 * this computer straight to the AI provider. The answer has the same shape as the server's, so the chat does not
 * know the difference. Nothing is sent to Folio.
 */
import { FOLIO_AI_CONFIG } from "@/lib/folio-ai/config";
import { AIRequestError } from "@/lib/folio-ai/errors";
import { markGenerationDone, markGenerationLive } from "@/lib/folio-ai/live-generations";
import { readThinking } from "@/lib/folio-ai/model-info";
import { buildOperatingManual } from "@/lib/folio-ai/operating-manual";
import { prepareReplyMessages, readConversation } from "@/lib/folio-ai/reply-input";
import { runReply } from "@/lib/folio-ai/reply-stream";
import { formatWorkspaceContext, zonedClock, type ContextIdea, type ContextMilestone, type ContextProject, type ContextSubtask, type ContextTask } from "@/lib/folio-ai/workspace-context";
import { loadDesktopWorkspace } from "@/lib/desktop/desktop-workspace";
import { readLocalUser } from "@/lib/desktop/local-user";
import { readAIPreferences } from "@/lib/desktop/local-api/ai-preferences";
import { loadConfig } from "@/lib/desktop/local-api/ai-keys";
import { claimProviderRequest, getTask, touchTask } from "@/lib/desktop/local-api/ai-store";
import { readBody } from "@/lib/desktop/local-api/respond";

const TASK_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_BODY_BYTES = 4_400_000;
const SNAPSHOT_UNAVAILABLE = "## Workspace snapshot\nThe workspace could not be read just now, so you cannot see the person's projects or tasks in this reply. Say so if the answer depends on them, and do not guess ids.";
/** Told to the model so it does not promise what this computer cannot do without an account. */
const LOCAL_NOTE = "## This person uses Folio on this computer only\nThey have no Folio account, so Google Calendar and reminders are not available. Do not plan calendar or reminder actions; if they ask for one, say that it needs a Folio account.";

async function snapshot(): Promise<string> {
  try {
    const [data, user] = await Promise.all([loadDesktopWorkspace(), readLocalUser()]);
    if (!data) return SNAPSHOT_UNAVAILABLE;
    const timezone = user?.timezone || "UTC";
    const now = new Date();
    // Computed here only to make sure the zone is valid; an unknown zone falls back to UTC in the writer.
    zonedClock(now, timezone);
    const text = formatWorkspaceContext({
      userName: (user?.name || "").trim().split(/\s+/)[0] ?? "",
      now,
      timezone,
      projects: data.projects as unknown as ContextProject[],
      tasks: data.tasks as unknown as ContextTask[],
      subtasks: data.subtasks as unknown as ContextSubtask[],
      milestones: data.milestones as unknown as ContextMilestone[],
      ideas: data.ideas as unknown as ContextIdea[],
      calendar: null,
    });
    return `## Workspace snapshot (read at ${now.toISOString()})\n${text}`;
  } catch (error) {
    console.warn("[folio-ai] could not read the workspace for the snapshot:", error instanceof Error ? error.message : error);
    return SNAPSHOT_UNAVAILABLE;
  }
}

/** POST /api/ai/generate for a local user. Streams the same events the server does. */
export async function handleGenerate(request: Request, userId: string): Promise<Response> {
  const body = await readBody(request, MAX_BODY_BYTES);
  if (typeof body.taskId !== "string" || !TASK_ID.test(body.taskId)) {
    throw new AIRequestError("An active Folio AI task is required.", 400, "task_required");
  }
  const history = readConversation(body.messages);
  const resuming = body.resume === true;
  const thinking = readThinking(body.thinking);

  const config = await loadConfig();
  if (!config) throw new AIRequestError("Please add your API key in AI Settings.", 400, "api_key_required");

  const task = await getTask(userId, body.taskId);
  if (!task || (task.status !== "running" && task.status !== "queued")) {
    throw new AIRequestError("This Folio AI task is no longer active. Start a new message and try again.", 409, "task_not_active");
  }
  if (!await claimProviderRequest(userId, task.id)) {
    throw new AIRequestError("This task has already started an AI request. Start a new message to retry.", 409, "request_already_started");
  }

  const preferences = await readAIPreferences().catch(() => undefined);
  const messages = prepareReplyMessages(history, `${buildOperatingManual(preferences)}\n\n${await snapshot()}\n\n${LOCAL_NOTE}`);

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
      markGenerationLive(task.id);
      const checkIn = () => { touchTask(userId, task.id).catch(() => undefined); };
      checkIn();
      const keepAlive = setInterval(checkIn, FOLIO_AI_CONFIG.serverHeartbeatIntervalMilliseconds);
      try {
        await runReply({
          config, messages, thinking, resuming, controller,
          firstTokenTimeoutMs: FOLIO_AI_CONFIG.firstTokenTimeoutMilliseconds,
          taskId: task.id, send,
        });
        try { streamController.close(); } catch { /* already closed */ }
      } finally {
        clearInterval(keepAlive);
        markGenerationDone(task.id);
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
