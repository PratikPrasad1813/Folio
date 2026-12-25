/**
 * Folio AI BYOK engine.
 *
 * Folio ships no central AI provider key. Every request is made with the person's
 * own key, and this module is the single place where AI SDKs are constructed or
 * called. It runs in two places:
 *
 *   - on Folio's server, for the website and for desktop apps signed in to an account;
 *   - inside the desktop app for a local user (`config.device`), where the request
 *     goes from this computer straight to the provider and never touches Folio.
 *
 * Anthropic is spoken to with `@anthropic-ai/sdk`; every other provider speaks the
 * OpenAI chat format, so the `openai` SDK is pointed at its address. What differs
 * between providers is written down in @/lib/folio-ai/provider-catalog.
 *
 * Nothing here may read provider credentials from the environment. The person's
 * key arrives already opened (see @/lib/folio-ai/key-store) or, for apps older
 * than V1.8, in request headers; a request without a key fails fast with
 * `api_key_required`.
 */
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { AIRequestError } from "@/lib/folio-ai/errors";
import { FOLIO_AI_CONFIG } from "@/lib/folio-ai/config";
import { explainProviderError } from "@/lib/folio-ai/provider-errors";
import { createThinkFilter, stripThinking, textOfContent } from "@/lib/folio-ai/reply-text";
import { mediaAttachments, type Attachment } from "@/lib/folio-ai/attachments";
import type { ThinkingRequest } from "@/lib/folio-ai/model-info";
import { anthropicAttempts, thinkingFields, thinkingRoom } from "@/lib/folio-ai/thinking";

import {
  BYOK_PROVIDER_IDS,
  BYOK_PROVIDERS,
  isBYOKProviderId,
  isCloudProviderId,
  type BYOKProviderId,
  type BYOKProviderMeta,
  type ProviderWire,
} from "@/lib/folio-ai/provider-catalog";

export { BYOK_PROVIDER_IDS, BYOK_PROVIDERS, isBYOKProviderId };
export type { BYOKProviderId, BYOKProviderMeta };

export interface BYOKConfig {
  provider: BYOKProviderId;
  /** Empty for Ollama and LM Studio, which have no keys. */
  apiKey: string;
  model: string;
  /**
   * Set only by the desktop app for a local user: the request is made from this
   * computer with this `fetch`. Without it the code is running on Folio's server.
   */
  device?: { fetch: typeof fetch };
  /**
   * Only for Folio AI and Folio AI Lite: the address of the model on this computer, which is new every time it is
   * started. The key is then the password of that run.
   */
  baseURL?: string;
}

const HEADER_KEY = "x-user-ai-key";
const HEADER_PROVIDER = "x-user-ai-provider";
const HEADER_MODEL = "x-user-ai-model";

/**
 * Extracts and validates the BYOK credentials attached to an AI request.
 * Throws a 400 `api_key_required` error when no usable key is present.
 */
export function requireBYOKConfig(request: Request): BYOKConfig {
  const apiKey = (request.headers.get(HEADER_KEY) ?? "").trim();
  const providerRaw = (request.headers.get(HEADER_PROVIDER) ?? "").trim();
  const modelRaw = (request.headers.get(HEADER_MODEL) ?? "").trim();

  if (!apiKey) {
    throw new AIRequestError("Please provide an API key in AI Settings.", 400, "api_key_required");
  }
  if (apiKey.length < 8 || apiKey.length > 512) {
    throw new AIRequestError("Please provide an API key in AI Settings.", 400, "api_key_required");
  }
  if (!isCloudProviderId(providerRaw)) {
    throw new AIRequestError("Please provide an API key in AI Settings.", 400, "api_key_required");
  }
  const meta = BYOK_PROVIDERS[providerRaw];
  const model = modelRaw && modelRaw.length <= 200 ? modelRaw : meta.defaultModel;
  return { provider: providerRaw, apiKey, model };
}

/** Builds the provider SDK client for a BYOK config. Never cached — keys are per-request. */
export function createBYOKClient(config: BYOKConfig): { kind: "anthropic"; client: Anthropic } | { kind: "openai"; client: OpenAI } {
  const meta = BYOK_PROVIDERS[config.provider];
  if ((meta.local || meta.onDevice) && !config.device) {
    // Folio's server must never call "localhost" for someone: that would be the server itself.
    throw new AIRequestError(
      meta.onDevice
        ? `${meta.shortLabel} runs on your own computer, so Folio’s server cannot use it. Use it in the Folio desktop app.`
        : `${meta.shortLabel} runs on your own computer, so Folio’s server cannot reach it. Use it in the Folio desktop app as a local user.`,
      400,
      "local_provider",
    );
  }
  if (meta.onDevice && !config.baseURL) {
    throw new AIRequestError(`${meta.shortLabel} is not running. Open AI Settings and switch it on again.`, 409, "ondevice_not_running");
  }
  const shared = {
    maxRetries: 0,
    ...(config.device ? { fetch: config.device.fetch, dangerouslyAllowBrowser: true } : {}),
  };
  if (meta.wire.protocol === "anthropic") {
    return { kind: "anthropic", client: new Anthropic({ apiKey: config.apiKey, ...shared }) };
  }
  return {
    kind: "openai",
    client: new OpenAI({
      // The SDK insists on a value; Ollama and LM Studio ignore it.
      apiKey: config.apiKey || "local",
      ...(config.baseURL ?? meta.wire.baseURL ? { baseURL: config.baseURL ?? meta.wire.baseURL } : {}),
      ...shared,
      ...(config.provider === "openrouter" ? { defaultHeaders: { "X-Title": "Folio Workspace Studio" } } : {}),
    }),
  };
}

/**
 * Translates provider SDK failures (rejected keys, rate limits, missing models, a
 * provider outage, a dropped connection) into AIRequestErrors, so every provider
 * shows the same calm, specific message. Cancelling a request (AbortError) passes
 * through untouched.
 */
function wrapProviderError(config: BYOKConfig, error: unknown): unknown {
  if (error instanceof AIRequestError) return error;
  if ((error as { name?: string })?.name === "AbortError" || (error as { name?: string })?.name === "APIUserAbortError") return error;
  const explained = explainProviderError(config.provider, config.model, error, [config.apiKey], config.device ? "device" : "server");
  // One line for whoever runs the server: what failed, never the key.
  console.error(`[folio-ai] ${config.provider} request failed`, { model: config.model, status: (error as { status?: unknown })?.status, code: explained.code, detail: explained.detail });
  return new AIRequestError(explained.message, explained.status, explained.code);
}

/** OpenAI models that think before they answer (the GPT-5 family and later, and the o-series). */
function isOpenAIReasoningModel(model: string): boolean {
  return /^(?:gpt-(?:[5-9]|\d{2,})|o\d)/i.test(model.trim());
}

/** Models that accept a `reasoning_effort` setting and do better with a light one. */
function takesReasoningEffort(provider: BYOKProviderId, model: string): boolean {
  return provider === "google" || (provider === "openai" && isOpenAIReasoningModel(model));
}

type LengthField = ProviderWire["lengthField"];
type ChatLimits =
  | { max_tokens: number; reasoning_effort?: "low" }
  | { max_completion_tokens: number; reasoning_effort?: "low" };

/**
 * Length and "thinking" settings for the OpenAI-style providers.
 *
 * Models that think before they answer count that thinking toward the length limit.
 * With a small limit, such a model can use up everything it is allowed and write no
 * reply at all, so these get more room (and, where it can be asked for, a lighter
 * thinking level). The numbers per provider are in the provider catalog.
 */
export function openAIChatLimits(
  provider: BYOKProviderId,
  model: string,
  maxOutputTokens: number,
  withReasoning = true,
  lengthField: LengthField = BYOK_PROVIDERS[provider].wire.lengthField,
): ChatLimits {
  const { wire } = BYOK_PROVIDERS[provider];
  const openAIThinks = provider === "openai" && isOpenAIReasoningModel(model);
  const multiplier = openAIThinks ? 4 : wire.outputMultiplier;
  const floor = openAIThinks ? 4096 : wire.minOutputTokens;
  const limit = Math.max(floor, maxOutputTokens * multiplier);
  const effort = withReasoning && takesReasoningEffort(provider, model) ? { reasoning_effort: "low" as const } : {};
  return lengthField === "max_tokens" ? { max_tokens: limit, ...effort } : { max_completion_tokens: limit, ...effort };
}

/** What a chat request looks like: with the optional settings or without, and how the length is named. */
interface RequestShape {
  optional: boolean;
  lengthField: LengthField;
}

function statusOf(error: unknown): number {
  const status = (error as { status?: unknown })?.status;
  return typeof status === "number" ? status : 0;
}

function messageOf(error: unknown): string {
  return String((error as { message?: unknown })?.message ?? "");
}

/**
 * After a refused request, the next, plainer way of asking — or null when asking
 * again would not help. A provider may not know an optional setting, or may want
 * the reply length named the other way.
 */
export function plainerShape(provider: BYOKProviderId, model: string, shape: RequestShape, error: unknown, thinking = false): RequestShape | null {
  if (error instanceof AIRequestError) return null;
  const status = statusOf(error);
  if (status !== 400 && status !== 422) return null;
  const message = messageOf(error);
  const wrongLengthName =
    message.includes(shape.lengthField) &&
    /unsupported|unknown|unrecogni[sz]ed|not (?:permitted|supported|allowed)|extra (?:inputs?|fields?|forbidden)|extra_forbidden|use ['"`]?max_/i.test(message);
  if (wrongLengthName) {
    return { ...shape, lengthField: shape.lengthField === "max_tokens" ? "max_completion_tokens" : "max_tokens" };
  }
  if (refusesTokenLimit(error)) return null; // asking for less is handled separately
  const { wire } = BYOK_PROVIDERS[provider];
  const hasOptional = thinking || wire.streamUsage || Boolean(wire.extraBody) || takesReasoningEffort(provider, model);
  if (!shape.optional || !hasOptional) return null;
  return explainProviderError(provider, model, error).retryableWithoutReasoning ? { ...shape, optional: false } : null;
}

const THINKING_REFUSED = "This model did not accept that thinking level, so Folio used the model’s own setting.";
const ABOUT_THINKING = /think|reason|effort|budget/i;

/** Sends a request, asking more plainly if the provider refuses the way it was put. */
async function sendAdapting<T>(
  config: BYOKConfig,
  send: (shape: RequestShape) => Promise<T>,
  thinking = false,
  onNotice?: (message: string) => void,
): Promise<T> {
  let shape: RequestShape = { optional: true, lengthField: BYOK_PROVIDERS[config.provider].wire.lengthField };
  for (let attempt = 0; ; attempt++) {
    try {
      return await send(shape);
    } catch (error) {
      const next = attempt < 2 ? plainerShape(config.provider, config.model, shape, error, thinking) : null;
      if (!next) throw error;
      if (thinking && shape.optional && !next.optional && ABOUT_THINKING.test(messageOf(error))) onNotice?.(THINKING_REFUSED);
      shape = next;
    }
  }
}

export interface StreamChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
  /** Pictures, PDFs and sound sent with a person's message. Text files are already part of `content`. */
  attachments?: Attachment[];
}

export interface StreamChatOptions {
  messages: StreamChatMessage[];
  signal: AbortSignal;
  maxOutputTokens: number;
  /** How hard to think. Left out for "Auto". */
  thinking?: ThinkingRequest;
  onToken: (text: string) => void;
  onUsage?: (usage: { promptTokens?: number; outputTokens?: number }) => void;
  /** The model is thinking: not part of the reply, but a sign that it is at work. */
  onThinking?: () => void;
  /** Something that was asked for had to be left out; the sentence says what. */
  onNotice?: (message: string) => void;
}

/** Refuses, in plain words, a file this provider's chat request has no place for. */
function checkMediaFits(config: BYOKConfig, messages: StreamChatMessage[]): boolean {
  const meta = BYOK_PROVIDERS[config.provider];
  const media = messages.flatMap(message => mediaAttachments(message.attachments ?? []));
  if (media.some(item => item.kind === "pdf") && !meta.wire.pdfInput) {
    throw new AIRequestError(`Folio cannot send PDF files to ${meta.shortLabel}. Remove the PDF, or choose another provider.`, 400, "attachment_unsupported");
  }
  if (media.some(item => item.kind === "audio") && !meta.wire.audioInput) {
    throw new AIRequestError(`Folio cannot send sound clips to ${meta.shortLabel}. Remove the clip, or choose another provider.`, 400, "attachment_unsupported");
  }
  return media.length > 0;
}

function openAIContent(message: StreamChatMessage) {
  const media = message.role === "user" ? mediaAttachments(message.attachments ?? []) : [];
  if (!media.length) return message.content;
  return [
    { type: "text" as const, text: message.content },
    ...media.map(item => {
      if (item.kind === "image") return { type: "image_url" as const, image_url: { url: `data:${item.mime};base64,${item.data}` } };
      if (item.kind === "pdf") return { type: "file" as const, file: { filename: item.name, file_data: `data:application/pdf;base64,${item.data}` } };
      return { type: "input_audio" as const, input_audio: { data: item.data, format: item.mime === "audio/wav" ? "wav" as const : "mp3" as const } };
    }),
  ];
}

function anthropicContent(message: StreamChatMessage): Anthropic.MessageParam["content"] {
  const media = message.role === "user" ? mediaAttachments(message.attachments ?? []) : [];
  if (!media.length) return message.content;
  const blocks: Anthropic.ContentBlockParam[] = [];
  for (const item of media) {
    if (item.kind === "image") {
      blocks.push({ type: "image", source: { type: "base64", media_type: item.mime as "image/jpeg" | "image/png" | "image/webp" | "image/gif", data: item.data } });
    } else if (item.kind === "pdf") {
      blocks.push({ type: "document", title: item.name, source: { type: "base64", media_type: "application/pdf", data: item.data } });
    }
  }
  blocks.push({ type: "text", text: message.content });
  return blocks;
}

/** A refusal that is about an attached file, said in a way that tells the person what to do. */
function wrapFileError(config: BYOKConfig, hasMedia: boolean, error: unknown): unknown {
  const status = statusOf(error);
  if (hasMedia && (status === 413 || ((status === 400 || status === 415 || status === 422) && /image|vision|multimodal|modalit|file|document|audio|pdf|content/i.test(messageOf(error))))) {
    const name = BYOK_PROVIDERS[config.provider].shortLabel;
    return new AIRequestError(`${name} could not read the attached file with this model. Pick a model that accepts it, or send your message without the file.`, 400, "attachment_refused");
  }
  return wrapProviderError(config, error);
}

/**
 * Streams a chat completion from the configured provider, forwarding tokens as
 * they arrive. System messages are folded into the provider-native system slot
 * (Anthropic top-level `system`, OpenAI `system` role).
 */
export async function streamBYOKChat(config: BYOKConfig, options: StreamChatOptions): Promise<void> {
  // Folio asks for room to write a whole plan. A model that allows less says so before it
  // writes anything, so ask again with a smaller limit instead of failing the person's request.
  const ladder = [...new Set([options.maxOutputTokens, 4096, 2048].filter(value => value <= options.maxOutputTokens))];
  let wroteSomething = false;
  const watched: StreamChatOptions = { ...options, onToken: token => { wroteSomething = true; options.onToken(token); } };
  for (let attempt = 0; attempt < ladder.length; attempt++) {
    try {
      await streamOnce(config, watched, ladder[attempt]);
      return;
    } catch (error) {
      const tooBig = error instanceof TokenLimitRefused;
      if (tooBig && !wroteSomething && attempt < ladder.length - 1) {
        console.warn(`[folio-ai] ${config.provider} model ${config.model} allows fewer than ${ladder[attempt]} output tokens; retrying with ${ladder[attempt + 1]}`);
        continue;
      }
      throw tooBig ? wrapProviderError(config, error.original) : error;
    }
  }
}

/** The provider said the requested reply length is more than this model allows. */
class TokenLimitRefused extends Error {
  constructor(readonly original: unknown) { super("token limit refused"); }
}
function refusesTokenLimit(error: unknown): boolean {
  const status = statusOf(error);
  const message = messageOf(error);
  // Some free plans also count the room asked for against a per-minute allowance.
  if (status === 413) return /tokens per minute|request too large/i.test(message);
  if (status !== 400 && status !== 422) return false;
  // Some providers name the refused setting in a field of its own, not in the sentence.
  const param = (error as { param?: unknown })?.param;
  if (param === "max_tokens" || param === "max_completion_tokens") return true;
  return /max(?:imum)?[_ ]?(?:completion[_ ]|output[_ ])?tokens|(?:completion|output) tokens|token limit/i.test(message);
}

async function streamOnce(config: BYOKConfig, options: StreamChatOptions, maxOutputTokens: number): Promise<void> {
  const hasMedia = checkMediaFits(config, options.messages);
  const client = createBYOKClient(config);
  const systemText = options.messages.filter(m => m.role === "system").map(m => m.content).join("\n\n");
  const chatMessages = options.messages.filter(m => m.role !== "system");

  if (client.kind === "anthropic") {
    const attempts = anthropicAttempts(options.thinking);
    let stream;
    for (let index = 0; !stream; index++) {
      const attempt = attempts[index];
      try {
        stream = await client.client.messages.create(
          {
            model: config.model,
            max_tokens: Math.max(256, maxOutputTokens) + attempt.extraTokens,
            ...(systemText ? { system: systemText } : {}),
            messages: chatMessages.map(m => ({ role: m.role as "user" | "assistant", content: anthropicContent(m) })),
            ...(attempt.params as Partial<Anthropic.MessageCreateParamsStreaming>),
            stream: true,
          },
          { signal: options.signal },
        );
      } catch (error) {
        if (refusesTokenLimit(error)) throw new TokenLimitRefused(error);
        // Claude generations word thinking differently: try the next way before giving up.
        if (index < attempts.length - 1 && statusOf(error) === 400 && ABOUT_THINKING.test(messageOf(error))) {
          if (index === attempts.length - 2) options.onNotice?.(THINKING_REFUSED);
          continue;
        }
        throw wrapFileError(config, hasMedia, error);
      }
    }
    try {
      for await (const event of stream) {
        if (event.type === "content_block_delta" && event.delta.type === "text_delta" && event.delta.text) {
          options.onToken(event.delta.text);
        } else if (event.type === "content_block_delta" && event.delta.type === "thinking_delta") {
          options.onThinking?.();
        } else if (event.type === "message_start" && event.message.usage?.input_tokens !== undefined) {
          options.onUsage?.({ promptTokens: event.message.usage.input_tokens });
        } else if (event.type === "message_delta" && event.usage?.output_tokens !== undefined) {
          options.onUsage?.({ outputTokens: event.usage.output_tokens });
        }
      }
    } catch (error) {
      // A problem in the middle of the answer (provider overloaded, connection dropped) reads like any other.
      throw wrapProviderError(config, error);
    }
    return;
  }

  const { wire } = BYOK_PROVIDERS[config.provider];
  // Providers that already get extra room for thinking do not need it twice.
  const room = wire.outputMultiplier > 1 || config.provider === "openai" ? 1 : thinkingRoom(options.thinking);
  const messages = chatMessages.map(m => ({ role: m.role as "user" | "assistant", content: openAIContent(m) })) as OpenAI.Chat.Completions.ChatCompletionMessageParam[];
  const asksToThink = Object.keys(thinkingFields(config.provider, options.thinking, config.model)).length > 0;
  let stream;
  try {
    stream = await sendAdapting(
      config,
      shape =>
        client.client.chat.completions.create(
          {
            model: config.model,
            ...openAIChatLimits(config.provider, config.model, maxOutputTokens * room, shape.optional, shape.lengthField),
            messages: systemText ? [{ role: "system" as const, content: systemText }, ...messages] : messages,
            stream: true as const,
            ...(shape.optional && wire.streamUsage ? { stream_options: { include_usage: true } } : {}),
            ...(shape.optional ? wire.extraBody : {}),
            ...(shape.optional ? thinkingFields(config.provider, options.thinking, config.model) : {}),
          },
          { signal: options.signal },
        ),
      asksToThink,
      options.onNotice,
    );
  } catch (error) {
    if (refusesTokenLimit(error)) throw new TokenLimitRefused(error);
    throw wrapFileError(config, hasMedia, error);
  }
  const reply = createThinkFilter(options.onToken);
  try {
    for await (const chunk of stream) {
      const delta = chunk.choices?.[0]?.delta as { content?: unknown; reasoning_content?: unknown; reasoning?: unknown } | undefined;
      if (delta?.reasoning_content || delta?.reasoning) options.onThinking?.();
      const token = textOfContent(delta?.content);
      if (token) reply.push(token);
      if (chunk.usage) {
        options.onUsage?.({
          promptTokens: chunk.usage.prompt_tokens ?? undefined,
          outputTokens: chunk.usage.completion_tokens ?? undefined,
        });
      }
    }
    reply.end();
  } catch (error) {
    throw wrapProviderError(config, error);
  }
}

/* ------------------------------------------------------------------ */
/* Structured workspace planning: executeWorkspaceAI                    */
/* ------------------------------------------------------------------ */

export type WorkspaceAIIntent = "create_task" | "create_project" | "decompose_goal" | "plan_schedule";

export interface WorkspaceAITask {
  title: string;
  description: string;
  priority: "Urgent" | "High" | "Medium" | "Low" | "None";
  estimatedMinutes: number;
  subtasks: string[];
}

export interface WorkspaceAIPlan {
  intent: WorkspaceAIIntent;
  project: { name: string; description: string; color: string } | null;
  tasks: WorkspaceAITask[];
  summary: string;
}

export const WORKSPACE_AI_INTENTS: WorkspaceAIIntent[] = ["create_task", "create_project", "decompose_goal", "plan_schedule"];

const FOLIO_COLORS = ["violet", "green", "peach", "blue", "yellow", "pink"];
const TASK_PRIORITIES = ["Urgent", "High", "Medium", "Low", "None"];

const WORKSPACE_AI_SYSTEM_PROMPT = `You are the Folio workspace planning engine. The user gives you one natural-language request about their personal workspace, and you reply with ONLY a JSON object — no prose, no markdown fences, no explanation — matching exactly this shape:

{"intent":"create_task|create_project|decompose_goal|plan_schedule","project":{"name":"...","description":"...","color":"violet|green|peach|blue|yellow|pink"},"tasks":[{"title":"...","description":"...","priority":"Urgent|High|Medium|Low|None","estimatedMinutes":30,"subtasks":["..."]}],"summary":"one or two sentences describing the plan"}

Rules:
- intent: "create_task" for one concrete task, "create_project" when the user starts a new initiative, "decompose_goal" when a broad goal must be broken into steps, "plan_schedule" when the user asks to organize or schedule existing/next work.
- Include "project" only for "create_project" (and for "decompose_goal" when a container project clearly helps). color MUST be one of violet, green, peach, blue, yellow, pink.
- "tasks" holds 1 task for "create_task", and up to 8 concrete, ordered, actionable steps otherwise. Titles are short imperative phrases. "estimatedMinutes" is a realistic integer between 5 and 480. "subtasks" holds up to 4 short strings and may be empty.
- "priority" MUST be one of Urgent, High, Medium, Low, None.
- "summary" is one or two plain sentences, no markdown.
- Output raw JSON only. Never wrap it in \`\`\` fences. Never add keys beyond the documented shape.`;

/**
 * Robustly cleans model output before JSON parsing: strips ```json / ``` code
 * fences, JS-style comments, trailing commas, and stray whitespace.
 */
export function sanitizeJsonPayload(raw: string): string {
  let text = raw.trim();
  text = text.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
  text = text.replace(/```(?:json)?\s*([\s\S]*?)\s*```/gi, "$1").trim();
  // Extract the outermost JSON object when the model adds prose around it.
  const firstBrace = text.indexOf("{");
  const lastBrace = text.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) text = text.slice(firstBrace, lastBrace + 1);
  text = text.replace(/\/\*[\s\S]*?\*\//g, "");
  text = text.replace(/\/\/[^\n]*/g, "");
  text = text.replace(/,\s*([}\]])/g, "$1");
  return text.trim();
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const parsed = typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.round(parsed)));
}

function coercePlan(parsed: unknown): WorkspaceAIPlan {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new AIRequestError("The AI response could not be parsed as a workspace plan.", 502, "invalid_model_json");
  }
  const record = parsed as Record<string, unknown>;
  const intent = WORKSPACE_AI_INTENTS.includes(record.intent as WorkspaceAIIntent)
    ? (record.intent as WorkspaceAIIntent)
    : record.project ? "create_project" : "create_task";

  let project: WorkspaceAIPlan["project"] = null;
  if (record.project && typeof record.project === "object" && !Array.isArray(record.project)) {
    const rawProject = record.project as Record<string, unknown>;
    const name = String(rawProject.name ?? "").trim().slice(0, 120);
    if (name) {
      project = {
        name,
        description: String(rawProject.description ?? "").trim().slice(0, 600),
        color: FOLIO_COLORS.includes(String(rawProject.color)) ? String(rawProject.color) : "violet",
      };
    }
  }

  const rawTasks = Array.isArray(record.tasks) ? record.tasks : [];
  const tasks: WorkspaceAITask[] = [];
  for (const entry of rawTasks.slice(0, 12)) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const rawTask = entry as Record<string, unknown>;
    const title = String(rawTask.title ?? "").trim().slice(0, 200);
    if (!title) continue;
    const priority = TASK_PRIORITIES.includes(String(rawTask.priority)) ? String(rawTask.priority) as WorkspaceAITask["priority"] : "Medium";
    const subtasks = Array.isArray(rawTask.subtasks)
      ? rawTask.subtasks.map(item => String(item ?? "").trim().slice(0, 200)).filter(Boolean).slice(0, 6)
      : [];
    tasks.push({
      title,
      description: String(rawTask.description ?? "").trim().slice(0, 600),
      priority,
      estimatedMinutes: clampInt(rawTask.estimatedMinutes, 5, 480, 30),
      subtasks,
    });
  }
  if (!tasks.length) {
    throw new AIRequestError("The AI response did not include any usable tasks.", 502, "invalid_model_json");
  }

  const summary = String(record.summary ?? "").trim().slice(0, 600) || `Prepared ${tasks.length} task${tasks.length === 1 ? "" : "s"} for your workspace.`;
  return { intent, project, tasks, summary };
}

/**
 * One-shot structured planner: asks the configured BYOK provider to turn a
 * natural-language prompt into a validated workspace plan JSON document.
 */
export async function executeWorkspaceAI(prompt: string, config: BYOKConfig): Promise<WorkspaceAIPlan> {
  const client = createBYOKClient(config);
  const maxOutputTokens = FOLIO_AI_CONFIG.maxOutputTokens;
  let raw = "";

  if (client.kind === "anthropic") {
    let response;
    try {
      response = await client.client.messages.create(
        {
          model: config.model,
          max_tokens: maxOutputTokens,
          system: WORKSPACE_AI_SYSTEM_PROMPT,
          messages: [{ role: "user", content: prompt }],
        },
        { maxRetries: 0 },
      );
    } catch (error) {
      throw wrapProviderError(config, error);
    }
    raw = response.content
      .map(block => (block.type === "text" ? block.text : ""))
      .join("")
      .trim();
  } else {
    let response;
    try {
      response = await sendAdapting(config, shape =>
        client.client.chat.completions.create({
          model: config.model,
          ...openAIChatLimits(config.provider, config.model, maxOutputTokens, shape.optional, shape.lengthField),
          messages: [
            { role: "system" as const, content: WORKSPACE_AI_SYSTEM_PROMPT },
            { role: "user" as const, content: prompt },
          ],
          ...(shape.optional ? BYOK_PROVIDERS[config.provider].wire.extraBody : {}),
        }),
      );
    } catch (error) {
      throw wrapProviderError(config, error);
    }
    raw = stripThinking(textOfContent(response.choices?.[0]?.message?.content)).trim();
  }

  if (!raw) {
    throw new AIRequestError("The AI returned an empty response. Try rephrasing the request.", 502, "empty_model_response");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(sanitizeJsonPayload(raw));
  } catch {
    throw new AIRequestError("The AI response was not valid JSON. Try again or pick another model.", 502, "invalid_model_json");
  }
  return coercePlan(parsed);
}
