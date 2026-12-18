/**
 * Folio AI chats for a local user: the list of conversations, their messages, and the tasks that track each reply.
 * Each function checks what the page sent with the same rules, and the same words, as Folio's server.
 */
import { FOLIO_AI_CONFIG } from "@/lib/folio-ai/config";
import { AIRequestError } from "@/lib/folio-ai/errors";
import { legacyReservation, legacyUsage } from "@/lib/folio-ai/legacy-usage";
import { AI_TASK_STATUSES, type AIActionResult, type AITaskStatus } from "@/lib/folio-ai/types";
import * as store from "@/lib/desktop/local-api/ai-store";
import { ok, readBody } from "@/lib/desktop/local-api/respond";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CONTENT_MAX = 64_000;

function plainId(value: string, message: string): string {
  if (!UUID.test(value)) throw new AIRequestError(message, 400, "invalid_id");
  return value;
}

/** The task ids a page lost on a reload, from `?interrupted=a,b`. */
function interrupted(url: URL): string[] {
  return (url.searchParams.get("interrupted") || "").split(",").map(part => part.trim()).filter(id => UUID.test(id));
}

/* ------------------------------ conversations ------------------------------ */

export async function listConversations(userId: string): Promise<Response> {
  return ok({ conversations: await store.listConversations(userId) });
}

export async function createConversation(request: Request, userId: string): Promise<Response> {
  const body = await readBody(request, 2_048);
  const title = typeof body.title === "string" ? body.title.trim().slice(0, store.TITLE_MAX) : "";
  return ok({ conversation: await store.createConversation(userId, title || "New conversation") }, 201);
}

export async function openConversation(url: URL, userId: string, id: string): Promise<Response> {
  plainId(id, "Invalid conversation ID.");
  return ok(await store.loadConversation(userId, id, interrupted(url)));
}

export async function renameConversation(request: Request, userId: string, id: string): Promise<Response> {
  plainId(id, "Invalid conversation ID.");
  const body = await readBody(request, 2_048);
  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (!title || title.length > store.TITLE_MAX) throw new AIRequestError("Enter a conversation name of 1–120 characters.", 400, "invalid_title");
  return ok({ conversation: await store.renameConversation(userId, id, title) });
}

export async function deleteConversation(userId: string, id: string): Promise<Response> {
  plainId(id, "Invalid conversation ID.");
  await store.deleteConversation(userId, id);
  return ok({ deleted: true });
}

export async function branchConversation(userId: string, id: string): Promise<Response> {
  plainId(id, "Invalid conversation ID.");
  return ok({ conversation: await store.branchConversation(userId, id) }, 201);
}

function message(raw: unknown, index: number): store.IncomingMessage {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new AIRequestError(`Message ${index + 1} is invalid.`, 400, "invalid_message");
  const entry = raw as Record<string, unknown>;
  if (entry.role !== "user" && entry.role !== "assistant") throw new AIRequestError(`Message ${index + 1} must be from the user or the assistant.`, 400, "invalid_message");
  if (typeof entry.content !== "string" || entry.content.length > CONTENT_MAX) throw new AIRequestError(`Message ${index + 1} content is missing or too long.`, 400, "invalid_message");
  const out: store.IncomingMessage = { role: entry.role, content: entry.content };
  if (entry.id !== undefined && entry.id !== null) {
    if (typeof entry.id !== "string" || !UUID.test(entry.id)) throw new AIRequestError("Invalid message identifier.", 400, "invalid_message");
    out.id = entry.id;
  }
  if (entry.generationId !== undefined && entry.generationId !== null) {
    if (typeof entry.generationId !== "string" || !UUID.test(entry.generationId)) throw new AIRequestError("Invalid generation identifier.", 400, "invalid_message");
    out.generationId = entry.role === "assistant" ? entry.generationId : null;
  }
  if (entry.generationStatus !== undefined && entry.generationStatus !== null) {
    if (!["complete", "cancelled", "error"].includes(String(entry.generationStatus))) throw new AIRequestError("Invalid generation status.", 400, "invalid_message");
    out.generationStatus = String(entry.generationStatus);
  }
  if (entry.plan !== undefined && entry.plan !== null) {
    if (typeof entry.plan !== "object" || Array.isArray(entry.plan)) throw new AIRequestError("Invalid action plan.", 400, "invalid_message");
    out.plan = entry.plan;
  }
  if (entry.results !== undefined && entry.results !== null) {
    if (!Array.isArray(entry.results) || entry.results.length > 25) throw new AIRequestError("Invalid action results.", 400, "invalid_message");
    out.results = entry.results;
  }
  return out;
}

export async function saveMessages(request: Request, userId: string, id: string): Promise<Response> {
  plainId(id, "Invalid conversation ID.");
  const body = await readBody(request, 200_000);
  if (!Array.isArray(body.messages) || body.messages.length === 0 || body.messages.length > 20) {
    throw new AIRequestError("Provide 1–20 messages to save.", 400, "invalid_message");
  }
  const result = await store.saveMessages(userId, id, body.messages.map(message));
  return ok(result, 201);
}

/* ---------------------------------- tasks ---------------------------------- */

export async function listTasks(url: URL, userId: string): Promise<Response> {
  const conversationId = url.searchParams.get("conversationId");
  if (conversationId) {
    plainId(conversationId, "Invalid conversation ID.");
    return ok({ tasks: await store.listTasksForConversation(userId, conversationId, interrupted(url)) });
  }
  return ok({ tasks: await store.listActiveTasks(userId, interrupted(url)) });
}

const TASK_KEYS = ["generationId", "conversationId", "prompt", "modelId", "userMessageId", "assistantMessageId", "resumeTaskId", "keepPartial"];

export async function createTask(request: Request, userId: string): Promise<Response> {
  const body = await readBody(request, 64_000);
  if (Object.keys(body).some(key => !TASK_KEYS.includes(key))) throw new AIRequestError("Unexpected field in AI task request.", 400, "invalid_fields");
  const generationId = typeof body.generationId === "string" ? body.generationId.trim() : "";
  if (!UUID.test(generationId)) throw new AIRequestError("Invalid generation identifier.", 400, "invalid_generation_id");
  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  if (!prompt) throw new AIRequestError("Enter a message before sending it.", 400, "empty_input");
  if (prompt.length > FOLIO_AI_CONFIG.maxInputCharacters) {
    throw new AIRequestError(`Messages are limited to ${FOLIO_AI_CONFIG.maxInputCharacters.toLocaleString()} characters.`, 413, "input_too_long");
  }
  const conversationId = typeof body.conversationId === "string" && body.conversationId.trim() ? body.conversationId.trim() : null;
  if (conversationId) plainId(conversationId, "Invalid conversation ID.");
  const idOrNull = (value: unknown) => (typeof value === "string" && UUID.test(value) ? value : null);
  const modelId = typeof body.modelId === "string" && body.modelId.trim() ? body.modelId.trim().slice(0, 120) : FOLIO_AI_CONFIG.modelId;

  const result = await store.createOrReuseTask(userId, {
    generationId, conversationId, prompt, modelId,
    userMessageId: idOrNull(body.userMessageId),
    assistantMessageId: idOrNull(body.assistantMessageId),
    resumeTaskId: idOrNull(body.resumeTaskId),
    keepPartial: body.keepPartial === true,
  });
  return ok({ ...result, reservation: legacyReservation(generationId, result.task.id), usage: legacyUsage() }, result.reused ? 200 : 201);
}

export async function readTask(userId: string, id: string): Promise<Response> {
  plainId(id, "Invalid task ID.");
  const task = await store.getTask(userId, id);
  if (!task) throw new AIRequestError("AI task not found.", 404, "task_not_found");
  return ok({ task });
}

const PATCH_KEYS = ["status", "stage", "partialContent", "tokenCount", "usageTokens", "plan", "results", "errorMessage"];
type Plan = { actions: { id: string; params: Record<string, unknown> }[] };

export async function updateTask(request: Request, userId: string, id: string): Promise<Response> {
  plainId(id, "Invalid task ID.");
  const body = await readBody(request, 200_000);
  if (Object.keys(body).some(key => !PATCH_KEYS.includes(key))) throw new AIRequestError("Unexpected field in AI task update.", 400, "invalid_fields");

  const patch: store.UpdateTaskInput = {};
  if (body.status !== undefined) {
    if (typeof body.status !== "string" || !AI_TASK_STATUSES.includes(body.status as AITaskStatus)) throw new AIRequestError("Invalid AI task status.", 400, "invalid_status");
    patch.status = body.status as AITaskStatus;
  }
  if (body.stage !== undefined) {
    if (typeof body.stage !== "string" || body.stage.length > 240) throw new AIRequestError("Task stage description is invalid.", 400, "invalid_task");
    patch.stage = body.stage.trim();
  }
  if (body.partialContent !== undefined) {
    if (typeof body.partialContent !== "string" || body.partialContent.length > CONTENT_MAX) throw new AIRequestError("Task content exceeds the maximum allowed size.", 400, "invalid_task");
    patch.partialContent = body.partialContent;
  }
  if (body.tokenCount !== undefined) {
    if (typeof body.tokenCount !== "number" || !Number.isFinite(body.tokenCount) || body.tokenCount < 0) throw new AIRequestError("Invalid token count.", 400, "invalid_task");
    patch.tokenCount = Math.floor(body.tokenCount);
  }
  if (body.plan !== undefined) {
    if (body.plan !== null && (typeof body.plan !== "object" || Array.isArray(body.plan))) throw new AIRequestError("Invalid action plan.", 400, "invalid_task");
    patch.plan = body.plan as Plan | null;
  }
  if (body.results !== undefined) {
    if (body.results !== null && (!Array.isArray(body.results) || body.results.length > 60)) throw new AIRequestError("Invalid action results.", 400, "invalid_task");
    patch.results = body.results as AIActionResult[] | null;
  }
  if (body.errorMessage !== undefined) {
    if (body.errorMessage !== null && typeof body.errorMessage !== "string") throw new AIRequestError("Invalid error message.", 400, "invalid_task");
    patch.errorMessage = typeof body.errorMessage === "string" ? body.errorMessage.slice(0, 400) : null;
  }
  return ok({ ...(await store.updateTask(userId, id, patch)), usage: legacyUsage() });
}
