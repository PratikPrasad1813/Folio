/**
 * A local user's AI chats, on this computer.
 *
 * This is the desktop twin of what Folio's server keeps in its database for a signed-in person (see
 * src/lib/folio-ai/tasks-service.ts and src/app/api/ai/conversations): conversations, their messages, and
 * the "tasks" that track each reply while it is being written. The answers have the same shape, so the
 * chat screens do not know the difference. Nothing here leaves this computer.
 */
import { getLocalDb } from "@/lib/desktop/local-db";
import { FOLIO_AI_CONFIG } from "@/lib/folio-ai/config";
import { AIRequestError } from "@/lib/folio-ai/errors";
import { liveGenerationIds } from "@/lib/folio-ai/live-generations";
import { splitAttachmentNote } from "@/lib/folio-ai/attachments";
import type { AIActionResult, AITaskRecord, AITaskStatus } from "@/lib/folio-ai/types";

type Row = Record<string, unknown>;
type PlanShape = { actions: { id: string; params: Record<string, unknown> }[] };

export const TITLE_MAX = 120;
const NEW_TITLE = "New conversation";

/** One thing at a time: there is a single local user, and this keeps a read and a write from interleaving. */
let tail: Promise<unknown> = Promise.resolve();
export function serial<T>(work: () => Promise<T>): Promise<T> {
  const next = tail.then(work, work);
  tail = next.catch(() => undefined);
  return next;
}

function uuid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, char => {
    const random = (Math.random() * 16) | 0;
    return (char === "x" ? random : (random & 0x3) | 0x8).toString(16);
  });
}

const stamp = (date: Date) => date.toISOString();
const json = (value: unknown) => (value === undefined || value === null ? null : JSON.stringify(value));
function parse<T>(value: unknown): T | null {
  if (typeof value !== "string" || !value) return null;
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}
const text = (value: unknown) => (value === null || value === undefined ? null : String(value));

function deriveTitle(prompt: string): string {
  const clean = splitAttachmentNote(prompt).text.replace(/\s+/g, " ").trim();
  if (!clean) return NEW_TITLE;
  return clean.length > 48 ? `${clean.slice(0, 47)}…` : clean;
}

/* ------------------------------------------------------------------ */
/* Row shapes                                                           */
/* ------------------------------------------------------------------ */

export interface ConversationRecord {
  id: string;
  userId: string;
  title: string;
  messageCount: number;
  lastMessageAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface MessageRecord {
  id: string;
  userId: string;
  conversationId: string;
  role: string;
  content: string;
  generationId: string | null;
  generationStatus: string | null;
  plan: PlanShape | null;
  results: AIActionResult[] | null;
  createdAt: string;
}

function conversationOf(row: Row): ConversationRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    title: String(row.title),
    messageCount: Number(row.message_count) || 0,
    lastMessageAt: String(row.last_message_at),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function messageOf(row: Row): MessageRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    conversationId: String(row.conversation_id),
    role: String(row.role),
    content: String(row.content ?? ""),
    generationId: text(row.generation_id),
    generationStatus: text(row.generation_status),
    plan: parse<PlanShape>(row.plan),
    results: parse<AIActionResult[]>(row.results),
    createdAt: String(row.created_at),
  };
}

function taskOf(row: Row): AITaskRecord {
  return {
    id: String(row.id),
    conversationId: String(row.conversation_id),
    generationId: String(row.generation_id),
    userMessageId: text(row.user_message_id),
    assistantMessageId: text(row.assistant_message_id),
    prompt: String(row.prompt),
    modelId: String(row.model_id),
    status: String(row.status) as AITaskStatus,
    stage: String(row.stage ?? ""),
    partialContent: String(row.partial_content ?? ""),
    tokenCount: Number(row.token_count) || 0,
    plan: parse<PlanShape>(row.plan),
    results: parse<AIActionResult[]>(row.results),
    errorMessage: text(row.error_message),
    startedAt: String(row.started_at),
    heartbeatAt: String(row.heartbeat_at),
    completedAt: text(row.completed_at),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

async function one(sql: string, params: unknown[] = []): Promise<Row | null> {
  const db = await getLocalDb();
  const rows = await db.select<Row[]>(sql, params);
  return rows[0] ?? null;
}
async function many(sql: string, params: unknown[] = []): Promise<Row[]> {
  const db = await getLocalDb();
  return db.select<Row[]>(sql, params);
}
async function run(sql: string, params: unknown[] = []): Promise<number> {
  const db = await getLocalDb();
  const result = await db.execute(sql, params);
  return Number(result?.rowsAffected ?? 0);
}

/* ------------------------------------------------------------------ */
/* Conversations                                                        */
/* ------------------------------------------------------------------ */

export function listConversations(userId: string): Promise<ConversationRecord[]> {
  return serial(async () => (await many("SELECT * FROM local_ai_conversations WHERE user_id = $1 ORDER BY last_message_at DESC LIMIT 50", [userId])).map(conversationOf));
}

export function createConversation(userId: string, title: string): Promise<ConversationRecord> {
  return serial(async () => {
    const now = stamp(new Date());
    const id = uuid();
    await run(
      "INSERT INTO local_ai_conversations (id, user_id, title, message_count, last_message_at, created_at, updated_at) VALUES ($1, $2, $3, 0, $4, $4, $4)",
      [id, userId, title.trim().slice(0, TITLE_MAX) || NEW_TITLE, now],
    );
    return conversationOf((await one("SELECT * FROM local_ai_conversations WHERE id = $1", [id]))!);
  });
}

export function renameConversation(userId: string, id: string, title: string): Promise<ConversationRecord> {
  return serial(async () => {
    const changed = await run("UPDATE local_ai_conversations SET title = $1, updated_at = $2 WHERE id = $3 AND user_id = $4", [title, stamp(new Date()), id, userId]);
    if (!changed) throw new AIRequestError("Conversation not found.", 404, "not_found");
    return conversationOf((await one("SELECT * FROM local_ai_conversations WHERE id = $1", [id]))!);
  });
}

export function deleteConversation(userId: string, id: string): Promise<void> {
  return serial(async () => {
    const changed = await run("DELETE FROM local_ai_conversations WHERE id = $1 AND user_id = $2", [id, userId]);
    if (!changed) throw new AIRequestError("Conversation not found.", 404, "not_found");
    await run("DELETE FROM local_ai_messages WHERE conversation_id = $1 AND user_id = $2", [id, userId]);
    await run("DELETE FROM local_ai_tasks WHERE conversation_id = $1 AND user_id = $2", [id, userId]);
  });
}

export function loadConversation(userId: string, id: string, interruptTaskIds: string[]): Promise<{ conversation: ConversationRecord; messages: MessageRecord[]; tasks: AITaskRecord[] }> {
  return serial(async () => {
    const found = await one("SELECT * FROM local_ai_conversations WHERE id = $1 AND user_id = $2", [id, userId]);
    if (!found) throw new AIRequestError("Conversation not found.", 404, "not_found");
    await reconcileStale(userId, { interruptTaskIds });
    const tasks = (await many("SELECT * FROM local_ai_tasks WHERE user_id = $1 AND conversation_id = $2 ORDER BY created_at ASC LIMIT 200", [userId, id])).map(taskOf);
    const messages = (await many("SELECT * FROM local_ai_messages WHERE conversation_id = $1 AND user_id = $2 ORDER BY created_at ASC LIMIT 500", [id, userId])).map(messageOf);
    return { conversation: conversationOf((await one("SELECT * FROM local_ai_conversations WHERE id = $1", [id]))!), messages, tasks };
  });
}

/** An independent copy of a conversation with the same messages. */
export function branchConversation(userId: string, id: string): Promise<ConversationRecord> {
  return serial(async () => {
    const source = await one("SELECT * FROM local_ai_conversations WHERE id = $1 AND user_id = $2", [id, userId]);
    if (!source) throw new AIRequestError("Conversation not found.", 404, "not_found");
    const messages = (await many("SELECT * FROM local_ai_messages WHERE conversation_id = $1 AND user_id = $2 ORDER BY created_at ASC LIMIT 500", [id, userId])).map(messageOf);
    const now = stamp(new Date());
    const branchId = uuid();
    await run(
      "INSERT INTO local_ai_conversations (id, user_id, title, message_count, last_message_at, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $5, $5)",
      [branchId, userId, `Branch: ${String(source.title)}`.slice(0, TITLE_MAX), messages.length, now],
    );
    for (const message of messages) {
      await run(
        "INSERT INTO local_ai_messages (id, user_id, conversation_id, role, content, generation_id, generation_status, plan, results, created_at) VALUES ($1, $2, $3, $4, $5, NULL, $6, $7, $8, $9)",
        [uuid(), userId, branchId, message.role, message.content, message.generationStatus, json(message.plan), json(message.results), message.createdAt],
      );
    }
    return conversationOf((await one("SELECT * FROM local_ai_conversations WHERE id = $1", [branchId]))!);
  });
}

export interface IncomingMessage {
  id?: string | null;
  role: string;
  content: string;
  generationId?: string | null;
  generationStatus?: string | null;
  plan?: unknown;
  results?: unknown;
}

/** Appends or updates messages in a conversation. Safe to repeat: the same message is never added twice. */
export function saveMessages(userId: string, conversationId: string, messages: IncomingMessage[]): Promise<{ inserted: MessageRecord[]; conversation: ConversationRecord }> {
  return serial(async () => {
    const conversation = await one("SELECT * FROM local_ai_conversations WHERE id = $1 AND user_id = $2", [conversationId, userId]);
    if (!conversation) throw new AIRequestError("Conversation not found.", 404, "not_found");
    const saved: MessageRecord[] = [];
    let added = 0;

    for (const message of messages) {
      const byGeneration = message.role === "assistant" && message.generationId
        ? await one("SELECT * FROM local_ai_messages WHERE user_id = $1 AND generation_id = $2", [userId, message.generationId])
        : null;
      const existing = byGeneration ?? (message.id ? await one("SELECT * FROM local_ai_messages WHERE id = $1 AND user_id = $2", [message.id, userId]) : null);
      if (existing) {
        const current = messageOf(existing);
        await run(
          "UPDATE local_ai_messages SET content = $1, generation_status = $2, plan = $3, results = $4 WHERE id = $5",
          [
            message.content || current.content,
            message.generationStatus ?? current.generationStatus,
            json(message.plan !== undefined ? message.plan : current.plan),
            json(message.results !== undefined ? message.results : current.results),
            current.id,
          ],
        );
        saved.push(messageOf((await one("SELECT * FROM local_ai_messages WHERE id = $1", [current.id]))!));
        continue;
      }
      const id = message.id || uuid();
      const created = await run(
        "INSERT OR IGNORE INTO local_ai_messages (id, user_id, conversation_id, role, content, generation_id, generation_status, plan, results, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)",
        [id, userId, conversationId, message.role, message.content, message.role === "assistant" ? message.generationId ?? null : null, message.generationStatus ?? null, json(message.plan), json(message.results), stamp(new Date())],
      );
      if (created) {
        saved.push(messageOf((await one("SELECT * FROM local_ai_messages WHERE id = $1", [id]))!));
        added += 1;
      }
    }

    if (saved.length) {
      const now = stamp(new Date());
      const current = conversationOf(conversation);
      const title = current.title === NEW_TITLE ? deriveTitle(messages.find(message => message.role === "user")?.content ?? "") : current.title;
      await run("UPDATE local_ai_conversations SET title = $1, message_count = $2, last_message_at = $3, updated_at = $3 WHERE id = $4", [title, current.messageCount + added, now, conversationId]);
    }
    return { inserted: saved, conversation: conversationOf((await one("SELECT * FROM local_ai_conversations WHERE id = $1", [conversationId]))!) };
  });
}

/* ------------------------------------------------------------------ */
/* Tasks (one per reply)                                                */
/* ------------------------------------------------------------------ */

/**
 * Closes any reply whose worker has gone quiet (or that the page says it lost on a reload), keeping what it had
 * written so far. A reply this app is still receiving from the provider is alive, whatever its last check-in says.
 */
async function reconcileStale(userId: string, options: { interruptTaskIds?: string[]; now?: Date } = {}): Promise<void> {
  const now = options.now ?? new Date();
  const cutoff = stamp(new Date(now.getTime() - FOLIO_AI_CONFIG.staleTaskTimeoutMilliseconds));
  const explicit = options.interruptTaskIds ?? [];
  const live = liveGenerationIds();
  const rows = (await many("SELECT * FROM local_ai_tasks WHERE user_id = $1 AND status IN ('queued', 'running')", [userId])).map(taskOf);
  for (const task of rows) {
    const reloaded = explicit.includes(task.id);
    const quiet = task.heartbeatAt <= cutoff && !live.includes(task.id);
    if (!reloaded && !quiet) continue;
    const stage = task.partialContent.trim() ? "Interrupted · partial reply saved" : "Interrupted before the reply started";
    const message = reloaded
      ? "Generation was interrupted when the page reloaded. Any partial output was saved. You can resume or retry below."
      : "Folio lost contact with this request for over a minute, so it was stopped. Nothing is wrong with your key. Any part of the reply that arrived was saved. Press Retry to ask again.";
    const at = stamp(now);
    await run("UPDATE local_ai_tasks SET status = 'failed', stage = $1, error_message = $2, completed_at = $3, updated_at = $3 WHERE id = $4", [stage, message, at, task.id]);
    await writeAssistantMessage(userId, task, task.partialContent, "error", undefined, undefined);
  }
}

/** Keeps the reply's message in step with its task, so history is right after a reload. */
async function writeAssistantMessage(userId: string, task: AITaskRecord, content: string, status: string | null, plan: PlanShape | null | undefined, results: AIActionResult[] | null | undefined): Promise<void> {
  const sets = ["content = $1", "generation_status = $2"];
  const params: unknown[] = [content, status];
  if (plan !== undefined) { params.push(json(plan)); sets.push(`plan = $${params.length}`); }
  if (results !== undefined) { params.push(json(results)); sets.push(`results = $${params.length}`); }
  params.push(userId);
  const user = `$${params.length}`;
  if (task.assistantMessageId) {
    params.push(task.assistantMessageId);
    await run(`UPDATE local_ai_messages SET ${sets.join(", ")} WHERE user_id = ${user} AND id = $${params.length}`, params);
  } else {
    params.push(task.generationId);
    await run(`UPDATE local_ai_messages SET ${sets.join(", ")} WHERE user_id = ${user} AND generation_id = $${params.length} AND role = 'assistant'`, params);
  }
}

export interface CreateTaskInput {
  generationId: string;
  conversationId?: string | null;
  prompt: string;
  modelId?: string;
  userMessageId?: string | null;
  assistantMessageId?: string | null;
  resumeTaskId?: string | null;
  keepPartial?: boolean;
}

export function createOrReuseTask(userId: string, input: CreateTaskInput): Promise<{ task: AITaskRecord; conversation: ConversationRecord; reused: boolean }> {
  return serial(async () => {
    const nowDate = new Date();
    const now = stamp(nowDate);
    await reconcileStale(userId, { now: nowDate });

    // The same request sent twice (a retry, a reconnect) finds the task it already made.
    const existing = await one("SELECT * FROM local_ai_tasks WHERE user_id = $1 AND generation_id = $2", [userId, input.generationId]);
    if (existing) {
      const conversation = await one("SELECT * FROM local_ai_conversations WHERE id = $1 AND user_id = $2", [String(existing.conversation_id), userId]);
      return { task: taskOf(existing), conversation: conversationOf(conversation!), reused: true };
    }

    const modelId = (input.modelId || FOLIO_AI_CONFIG.modelId).slice(0, 120);
    let conversationRow = input.conversationId ? await one("SELECT * FROM local_ai_conversations WHERE id = $1 AND user_id = $2", [input.conversationId, userId]) : null;
    if (!conversationRow) {
      const id = uuid();
      await run("INSERT INTO local_ai_conversations (id, user_id, title, message_count, last_message_at, created_at, updated_at) VALUES ($1, $2, $3, 0, $4, $4, $4)", [id, userId, deriveTitle(input.prompt), now]);
      conversationRow = await one("SELECT * FROM local_ai_conversations WHERE id = $1", [id]);
    }
    const conversation = conversationOf(conversationRow!);

    // Retrying or resuming an earlier reply works in place, without repeating the messages.
    if (input.resumeTaskId) {
      const prior = await one("SELECT * FROM local_ai_tasks WHERE id = $1 AND user_id = $2 AND conversation_id = $3", [input.resumeTaskId, userId, conversation.id]);
      if (prior) {
        const before = taskOf(prior);
        const content = input.keepPartial ? before.partialContent : "";
        const tokens = input.keepPartial ? before.tokenCount : 0;
        const stage = input.keepPartial && content ? "Resuming from saved checkpoint…" : "Queued · preparing workspace context…";
        if (before.assistantMessageId) {
          await run("UPDATE local_ai_messages SET content = $1, generation_id = $2, generation_status = NULL, plan = NULL, results = NULL WHERE id = $3 AND user_id = $4", [content, input.generationId, before.assistantMessageId, userId]);
        }
        await run(
          "UPDATE local_ai_tasks SET generation_id = $1, model_id = $2, status = 'queued', stage = $3, partial_content = $4, token_count = $5, plan = NULL, results = NULL, error_message = NULL, provider_request_started_at = NULL, started_at = $6, heartbeat_at = $6, completed_at = NULL, updated_at = $6 WHERE id = $7",
          [input.generationId, modelId, stage, content, tokens, now, before.id],
        );
        await run("UPDATE local_ai_conversations SET last_message_at = $1, updated_at = $1 WHERE id = $2", [now, conversation.id]);
        return { task: taskOf((await one("SELECT * FROM local_ai_tasks WHERE id = $1", [before.id]))!), conversation: { ...conversation, lastMessageAt: now, updatedAt: now }, reused: false };
      }
    }

    // The person's message, and an empty one for the reply that is about to be written.
    let userMessageId = input.userMessageId || uuid();
    const addedUser = await run(
      "INSERT OR IGNORE INTO local_ai_messages (id, user_id, conversation_id, role, content, generation_id, generation_status, created_at) VALUES ($1, $2, $3, 'user', $4, NULL, NULL, $5)",
      [userMessageId, userId, conversation.id, input.prompt, now],
    );
    const assistantAt = stamp(new Date(nowDate.getTime() + 1));
    const assistantExisting = await one("SELECT * FROM local_ai_messages WHERE user_id = $1 AND generation_id = $2", [userId, input.generationId]);
    let assistantMessageId = assistantExisting ? String(assistantExisting.id) : input.assistantMessageId || uuid();
    let addedAssistant = 0;
    if (assistantExisting) {
      await run("UPDATE local_ai_messages SET generation_status = NULL WHERE id = $1", [assistantMessageId]);
    } else {
      addedAssistant = await run(
        "INSERT OR IGNORE INTO local_ai_messages (id, user_id, conversation_id, role, content, generation_id, generation_status, created_at) VALUES ($1, $2, $3, 'assistant', '', $4, NULL, $5)",
        [assistantMessageId, userId, conversation.id, input.generationId, assistantAt],
      );
      if (!addedAssistant) assistantMessageId = input.assistantMessageId || assistantMessageId;
    }
    if (!addedUser) userMessageId = input.userMessageId || userMessageId;

    const title = conversation.title === NEW_TITLE ? deriveTitle(input.prompt) : conversation.title;
    await run(
      "UPDATE local_ai_conversations SET title = $1, message_count = $2, last_message_at = $3, updated_at = $3 WHERE id = $4",
      [title, conversation.messageCount + addedUser + addedAssistant, assistantAt, conversation.id],
    );
    const taskId = uuid();
    await run(
      "INSERT INTO local_ai_tasks (id, user_id, conversation_id, generation_id, user_message_id, assistant_message_id, prompt, model_id, status, stage, partial_content, token_count, started_at, heartbeat_at, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'queued', $9, '', 0, $10, $10, $10, $10)",
      [taskId, userId, conversation.id, input.generationId, userMessageId, assistantMessageId, input.prompt, modelId, "Queued · preparing workspace context…", now],
    );
    return {
      task: taskOf((await one("SELECT * FROM local_ai_tasks WHERE id = $1", [taskId]))!),
      conversation: conversationOf((await one("SELECT * FROM local_ai_conversations WHERE id = $1", [conversation.id]))!),
      reused: false,
    };
  });
}

export interface UpdateTaskInput {
  status?: AITaskStatus;
  stage?: string;
  partialContent?: string;
  tokenCount?: number;
  plan?: PlanShape | null;
  results?: AIActionResult[] | null;
  errorMessage?: string | null;
}

export function updateTask(userId: string, taskId: string, patch: UpdateTaskInput): Promise<{ task: AITaskRecord; cancelled: boolean }> {
  return serial(async () => {
    const found = await one("SELECT * FROM local_ai_tasks WHERE id = $1 AND user_id = $2", [taskId, userId]);
    if (!found) throw new AIRequestError("AI task was not found.", 404, "task_not_found");
    const task = taskOf(found);
    // A late "still running" check-in must never undo a task that has already finished or is waiting for review.
    if ((task.status === "cancelled" || task.status === "completed" || task.status === "waiting" || task.status === "failed") && (patch.status === "running" || patch.status === "queued")) {
      return { task, cancelled: task.status === "cancelled" };
    }
    const nowDate = new Date();
    const now = stamp(nowDate);
    const status: AITaskStatus = patch.status ?? task.status;
    const partial = patch.partialContent !== undefined && (patch.partialContent.length >= task.partialContent.length || status === "completed" || status === "waiting") ? patch.partialContent : task.partialContent;
    const tokens = typeof patch.tokenCount === "number" && Number.isFinite(patch.tokenCount) ? Math.max(task.tokenCount, Math.floor(patch.tokenCount)) : task.tokenCount;
    const plan = patch.plan !== undefined ? patch.plan : task.plan;
    const results = patch.results !== undefined ? patch.results : task.results;
    const stage = patch.stage?.trim() || (status === "completed" ? "Completed" : status === "waiting" ? "Action plan ready · waiting for review" : status === "cancelled" ? "Cancelled by user" : status === "failed" ? "Response interrupted" : task.stage);
    const finished = status === "completed" || status === "failed" || status === "cancelled";
    const completedAt = finished ? task.completedAt ?? now : null;
    const errorMessage = status === "failed" ? patch.errorMessage || task.errorMessage || "Generation could not be completed." : null;
    await run(
      "UPDATE local_ai_tasks SET status = $1, stage = $2, partial_content = $3, token_count = $4, plan = $5, results = $6, error_message = $7, heartbeat_at = $8, completed_at = $9, updated_at = $8 WHERE id = $10",
      [status, stage, partial, tokens, json(plan), json(results), errorMessage, now, completedAt, task.id],
    );
    const messageStatus = status === "completed" || status === "waiting" ? "complete" : status === "cancelled" ? "cancelled" : status === "failed" ? "error" : null;
    await writeAssistantMessage(userId, task, partial, messageStatus, plan, results);
    await run("UPDATE local_ai_conversations SET last_message_at = $1, updated_at = $1 WHERE id = $2", [now, task.conversationId]);
    return { task: taskOf((await one("SELECT * FROM local_ai_tasks WHERE id = $1", [task.id]))!), cancelled: status === "cancelled" };
  });
}

export function listTasksForConversation(userId: string, conversationId: string, interruptTaskIds: string[]): Promise<AITaskRecord[]> {
  return serial(async () => {
    await reconcileStale(userId, { interruptTaskIds });
    return (await many("SELECT * FROM local_ai_tasks WHERE user_id = $1 AND conversation_id = $2 ORDER BY created_at ASC LIMIT 200", [userId, conversationId])).map(taskOf);
  });
}

export function listActiveTasks(userId: string, interruptTaskIds: string[]): Promise<AITaskRecord[]> {
  return serial(async () => {
    await reconcileStale(userId, { interruptTaskIds });
    return (await many("SELECT * FROM local_ai_tasks WHERE user_id = $1 AND status IN ('queued', 'running', 'waiting') ORDER BY updated_at DESC LIMIT 20", [userId])).map(taskOf);
  });
}

export function getTask(userId: string, taskId: string): Promise<AITaskRecord | null> {
  return serial(async () => {
    await reconcileStale(userId);
    const row = await one("SELECT * FROM local_ai_tasks WHERE id = $1 AND user_id = $2", [taskId, userId]);
    return row ? taskOf(row) : null;
  });
}

/** Marks that the request to the provider has started. False when this reply already made its request. */
export function claimProviderRequest(userId: string, taskId: string): Promise<boolean> {
  return serial(async () => {
    const now = stamp(new Date());
    const changed = await run(
      "UPDATE local_ai_tasks SET status = 'running', provider_request_started_at = $1, heartbeat_at = $1, updated_at = $1 WHERE id = $2 AND user_id = $3 AND status IN ('queued', 'running') AND provider_request_started_at IS NULL",
      [now, taskId, userId],
    );
    return changed > 0;
  });
}

/** Tells the task checker a reply is still being written. */
export function touchTask(userId: string, taskId: string): Promise<void> {
  return serial(async () => {
    await run("UPDATE local_ai_tasks SET heartbeat_at = $1 WHERE id = $2 AND user_id = $3 AND status IN ('queued', 'running')", [stamp(new Date()), taskId, userId]);
  });
}

/** Everything about the saved conversations, used to check that the lists above agree with each other. */
export async function countRows(userId: string): Promise<{ conversations: number; messages: number; tasks: number }> {
  const count = async (table: string) => Number((await one(`SELECT COUNT(*) AS total FROM ${table} WHERE user_id = $1`, [userId]))?.total ?? 0);
  return { conversations: await count("local_ai_conversations"), messages: await count("local_ai_messages"), tasks: await count("local_ai_tasks") };
}

