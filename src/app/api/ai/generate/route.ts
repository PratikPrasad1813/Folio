import { desktopCorsPreflight, withDesktopCors } from "@/lib/sync-auth";
import { FOLIO_AI_CONFIG } from "@/lib/folio-ai/config";
import { aiError, aiJson, parseSmallJson, requireAIUser } from "@/lib/folio-ai/http";
import type { BYOKConfig } from "@/lib/folio-ai/byok-service";
import { resolveBYOKConfig } from "@/lib/folio-ai/resolve-config";
import { markGenerationDone, markGenerationLive } from "@/lib/folio-ai/live-generations";
import { claimProviderRequest, getAITaskById, touchAITaskHeartbeat } from "@/lib/folio-ai/tasks-service";
import { AIRequestError } from "@/lib/folio-ai/errors";
import { runReply } from "@/lib/folio-ai/reply-stream";
import { buildOperatingManual } from "@/lib/folio-ai/operating-manual";
import { buildWorkspaceContext } from "@/lib/folio-ai/workspace-context-server";
import { getAIPreferences } from "@/lib/folio-ai/preferences";
import { prepareReplyMessages, readConversation } from "@/lib/folio-ai/reply-input";
import { readThinking } from "@/lib/folio-ai/model-info";
import { loadSearchConfig } from "@/lib/folio-ai/search-key-store";
import { runSearchForModel } from "@/lib/folio-ai/web-search";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
// Vercel: a long plan can take a minute or two to write; 300 s is the most any plan allows (with Fluid compute, which is on by default).
export const maxDuration = 300;

const TASK_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// Room for attached files: hosted servers accept about 4.5 MB per request.
const MAX_BODY_BYTES = 4_400_000;
// How long we wait for the provider's first word. (The environment value exists so tests can use a short wait.)
const FIRST_TOKEN_TIMEOUT_MS = Number(process.env.FOLIO_AI_FIRST_TOKEN_TIMEOUT_MS) || FOLIO_AI_CONFIG.firstTokenTimeoutMilliseconds;
const SNAPSHOT_UNAVAILABLE = "## Workspace snapshot\nThe workspace could not be read just now, so you cannot see the person's projects or tasks in this reply. Say so if the answer depends on them, and do not guess ids.";

/**
 * GET: reports whether a usable AI key is saved (or, for apps older than V1.8,
 * sent in the request headers). The key itself is never returned.
 */
async function handleGET(request: Request) {
  try {
    const user = await requireAIUser(request);
    let configured = false;
    let provider = "";
    let model = "";
    try {
      const config = await resolveBYOKConfig(request, user.id);
      configured = true;
      provider = config.provider;
      model = config.model;
    } catch (error) {
      // "No key yet" is a normal answer; anything else (for example a server without an encryption key) must be shown.
      if (!(error instanceof AIRequestError) || error.code !== "api_key_required") throw error;
    }
    return aiJson({ configured, provider, model });
  } catch (error) {
    return aiError(error);
  }
}

async function handlePOST(request: Request) {
  try {
    const user = await requireAIUser(request);
    const body = await parseSmallJson(request, MAX_BODY_BYTES);
    if (typeof body.taskId !== "string" || !TASK_ID.test(body.taskId)) {
      throw new AIRequestError("An active Folio AI task is required.", 400, "task_required");
    }
    // Folio AI's own instructions and the workspace snapshot are written here, on the server, every time.
    // Any "system" message an older app sends is ignored, so every app version behaves the same.
    const history = readConversation(body.messages);
    // True when the app is asking the AI to carry on a reply that was cut off: the plan can only be checked once it is whole.
    const resuming = body.resume === true;
    // How hard to think, when the person picked a level. Left out, the model does what it usually does.
    const thinking = readThinking(body.thinking);

    // BYOK: the person's own key, opened from the encrypted store. Never from the server environment.
    const config: BYOKConfig = await resolveBYOKConfig(request, user.id);

    const task = await getAITaskById(user.id, body.taskId);
    // "queued" is the fresh state right after POST /api/ai/tasks: the first
    // generation request always arrives before any heartbeat could mark the
    // row "running". claimProviderRequest activates it atomically below.
    if (!task || (task.status !== "running" && task.status !== "queued")) {
      throw new AIRequestError("This Folio AI task is no longer active. Start a new message and try again.", 409, "task_not_active");
    }
    if (!await claimProviderRequest(user.id, task.id)) {
      throw new AIRequestError("This task has already started an AI request. Start a new message to retry.", 409, "request_already_started");
    }

    // What Folio AI knows: how to do its job, and the person's workspace as it is right now.
    // The name, presentation and style the person chose for their assistant, and what it may do with their calendar.
    // If they cannot be read, the defaults are used, and the calendar stays closed.
    const preferences = await getAIPreferences(user.id).then(result => result.preferences).catch(() => undefined);
    const calendar = preferences?.calendarAccess ?? "off";
    let snapshot: string;
    try {
      snapshot = `## Workspace snapshot (read at ${new Date().toISOString()})\n${await buildWorkspaceContext(user, undefined, calendar)}`;
    } catch (error) {
      console.warn("[folio-ai] could not read the workspace for the snapshot:", error instanceof Error ? error.message : error);
      snapshot = SNAPSHOT_UNAVAILABLE;
    }
    // The person's own search key, when they saved one: then Folio AI may look things up on the web.
    const searchConfig = await loadSearchConfig(user.id);
    const messages = prepareReplyMessages(history, `${buildOperatingManual(preferences, { search: searchConfig !== null, calendar })}\n\n${snapshot}`);

    const controller = new AbortController();
    const abortUpstream = () => controller.abort(request.signal.reason);
    request.signal.addEventListener("abort", abortUpstream, { once: true });

    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(streamController) {
        const send = (payload: Record<string, unknown>) => {
          streamController.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        };
        // From here until the reply ends, this server vouches for the task: the task checker
        // never calls a reply that is still streaming "stopped", and the check-in below keeps
        // the database record fresh as well.
        markGenerationLive(task.id);
        const checkIn = () => {
          touchAITaskHeartbeat(user.id, task.id).catch(error => {
            console.warn("[folio-ai] could not refresh a task's check-in:", error instanceof Error ? error.message : error);
          });
        };
        checkIn();
        const keepAlive = setInterval(checkIn, FOLIO_AI_CONFIG.serverHeartbeatIntervalMilliseconds);
        try {
          await runReply({
            config, messages, thinking, resuming, controller, firstTokenTimeoutMs: FIRST_TOKEN_TIMEOUT_MS, taskId: task.id, send,
            search: searchConfig ? (query, signal) => runSearchForModel(searchConfig, query, signal) : undefined,
          });
          // Close normally (not with an error) so the browser still receives anything sent above;
          // an errored stream throws away anything the browser has not read yet.
          try {
            streamController.close();
          } catch {
            // already closed
          }
        } finally {
          clearInterval(keepAlive);
          markGenerationDone(task.id);
          request.signal.removeEventListener("abort", abortUpstream);
        }
      },
      async cancel(reason) {
        controller.abort(reason);
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "private, no-store, no-transform",
        "X-Content-Type-Options": "nosniff",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (error) {
    return aiError(error);
  }
}

/* Desktop app access: Bearer sign-in plus CORS (see src/lib/sync-auth.ts). */
export const GET = withDesktopCors(handleGET);
export const POST = withDesktopCors(handlePOST);
export function OPTIONS(request: Request): Response { return desktopCorsPreflight(request); }
