/**
 * "Test connection" and "Refresh list" for AI Settings. Folio's server runs these
 * for the website and signed-in apps; the desktop app runs them itself for a local
 * user. Both spend a real request on the person's own key, and both answer in
 * plain English.
 */
import Anthropic from "@anthropic-ai/sdk";
import { AIRequestError } from "@/lib/folio-ai/errors";
import { streamBYOKChat, type BYOKConfig } from "@/lib/folio-ai/byok-service";
import { explainProviderError, redactSecrets, type RequestOrigin } from "@/lib/folio-ai/provider-errors";
import { BYOK_PROVIDERS, isKeylessProviderId, isLocalProviderId, isOnDeviceProviderId, type BYOKProviderId } from "@/lib/folio-ai/provider-catalog";
import { buildModelList, loadDirectory } from "@/lib/folio-ai/model-directory";
import { plainModel, type ModelInfo } from "@/lib/folio-ai/model-info";

export type ConnectionTestResult =
  | { ok: true; latencyMs: number; model: string; reply: string }
  | { ok: false; code: string; message: string };

const TEST_TIMEOUT_MS = 30_000;
/** A model on your own computer has to load into memory before its first answer. */
const LOCAL_TEST_TIMEOUT_MS = 120_000;

/** Sends one tiny message and reports whether the key, the model and the provider all work. */
export async function testConnection(config: BYOKConfig): Promise<ConnectionTestResult> {
  const local = isKeylessProviderId(config.provider);
  const timeout = local ? LOCAL_TEST_TIMEOUT_MS : TEST_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  const started = Date.now();
  let reply = "";
  try {
    await streamBYOKChat(config, {
      messages: [{ role: "user", content: "Reply with the single word: ready" }],
      signal: controller.signal,
      maxOutputTokens: 64,
      onToken: token => { reply += token; },
    });
    if (!reply.trim()) {
      return { ok: false, code: "provider_empty", message: `${isOnDeviceProviderId(config.provider) ? `${BYOK_PROVIDERS[config.provider].shortLabel} started` : local ? "The app answered" : "The key works"}, but this model sent back no text. Try again.` };
    }
    return { ok: true, latencyMs: Date.now() - started, model: config.model, reply: reply.trim().slice(0, 40) };
  } catch (error) {
    if (controller.signal.aborted) {
      return { ok: false, code: "provider_timeout", message: `${BYOK_PROVIDERS[config.provider].shortLabel} did not answer within ${timeout / 1000} seconds. Try again, or pick a ${local ? "smaller" : "faster"} model.` };
    }
    if (error instanceof AIRequestError) return { ok: false, code: error.code, message: error.message };
    const explained = explainProviderError(config.provider, config.model, error, [config.apiKey], originOf(config.device));
    return { ok: false, code: explained.code, message: explained.message };
  } finally {
    clearTimeout(timer);
  }
}

export interface ModelChoice { id: string; label: string; created?: string }

const LIST_TIMEOUT_MS = 15_000;
// OpenRouter alone offers several hundred.
const MAX_MODELS = 800;

/** When the provider says it added the model, as YYYY-MM-DD. */
function createdDate(item: Record<string, unknown>): string | undefined {
  const value = item.created_at ?? item.created;
  const time = typeof value === "number" ? value * 1000 : typeof value === "string" ? Date.parse(value) : Number.NaN;
  // Some providers send 0 or a placeholder instead of a date.
  return Number.isFinite(time) && time > Date.UTC(2020, 0, 1) && time < 4e12 ? new Date(time).toISOString().slice(0, 10) : undefined;
}

function originOf(device: BYOKConfig["device"]): RequestOrigin {
  return device ? "device" : "server";
}

/** Anthropic's own SDK asks the question, so the key is presented exactly the way the SDK (and the chat) presents it. */
async function listAnthropicModels(apiKey: string, signal: AbortSignal, device: BYOKConfig["device"]): Promise<unknown> {
  const client = new Anthropic({ apiKey, maxRetries: 0, ...(device ? { fetch: device.fetch, dangerouslyAllowBrowser: true } : {}) });
  const page = await client.models.list({ limit: 100 }, { signal });
  return { data: page.data };
}

function listHeaders(provider: BYOKProviderId, apiKey: string): Record<string, string> {
  if (isLocalProviderId(provider)) return {};
  if (provider === "google") return { "x-goog-api-key": apiKey };
  if (provider === "openrouter") return { Authorization: `Bearer ${apiKey}`, "X-Title": "Folio Workspace Studio" };
  // Sarvam's model list asks for its own header as well.
  if (provider === "sarvam") return { Authorization: `Bearer ${apiKey}`, "api-subscription-key": apiKey };
  return { Authorization: `Bearer ${apiKey}` };
}

/** Models that cannot hold a chat (speech, pictures, search indexing). */
const NOT_A_CHAT_MODEL = /(?:embed|rerank|moderation|whisper|tts|speech|transcribe|ocr|image|video|guard|orpheus)/i;
/** OpenAI's own list has a few more kinds to leave out. */
const NOT_FOR_OPENAI_CHAT = /(?:audio|realtime|search|computer-use|davinci|babbage|instruct|dall-e)/i;

/** Reads the model names out of whichever shape the provider answers in. */
export function toModelChoices(provider: BYOKProviderId, body: unknown): ModelChoice[] {
  const record = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const format = BYOK_PROVIDERS[provider].wire.modelList.format;
  const entries = (format === "google" || format === "cohere"
    ? Array.isArray(record.models) ? record.models : []
    : Array.isArray(record.data) ? record.data : []) as Record<string, unknown>[];
  const choices: ModelChoice[] = [];
  for (const item of entries) {
    if (!item || typeof item !== "object") continue;
    if (format === "google") {
      const id = typeof item.name === "string" ? item.name.replace(/^models\//, "") : "";
      const methods = Array.isArray(item.supportedGenerationMethods) ? item.supportedGenerationMethods : [];
      if (!id.startsWith("gemini") || !methods.includes("generateContent") || NOT_A_CHAT_MODEL.test(id)) continue;
      choices.push({ id, label: typeof item.displayName === "string" && item.displayName ? item.displayName : id });
      continue;
    }
    const id = format === "cohere" ? (typeof item.name === "string" ? item.name : "") : typeof item.id === "string" ? item.id : "";
    if (!id || NOT_A_CHAT_MODEL.test(id)) continue;
    // Sarvam also lists models that score or index text rather than chat.
    if (provider === "sarvam" && typeof item.type === "string" && item.type !== "chat") continue;
    if (provider === "openai" && (!/^(?:gpt-|o\d|chatgpt-)/i.test(id) || NOT_FOR_OPENAI_CHAT.test(id))) continue;
    // Mistral says outright which of its models can chat.
    if ((item.capabilities as { completion_chat?: unknown } | null | undefined)?.completion_chat === false) continue;
    let label = provider === "anthropic" ? item.display_name : provider === "openrouter" ? item.name : null;
    // Some of Sarvam's models have to be switched on for your account first.
    if (provider === "sarvam" && item.access === "provisioned") {
      label = `${typeof item.display_name === "string" && item.display_name ? item.display_name : id} (ask Sarvam for access)`;
    }
    const created = createdDate(item);
    choices.push({ id, label: typeof label === "string" && label ? label : id, ...(created ? { created } : {}) });
  }
  const seen = new Set<string>();
  return choices
    .filter(choice => /^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,199}$/.test(choice.id) && !seen.has(choice.id) && !!seen.add(choice.id))
    .sort((a, b) => a.id.localeCompare(b.id))
    .slice(0, MAX_MODELS);
}

/** The provider's own sentence, from the few places providers put it. */
function errorSentence(body: unknown): string {
  const record = body as { error?: { message?: unknown } | string; message?: unknown } | null;
  if (!record || typeof record !== "object") return "";
  if (record.error && typeof record.error === "object" && typeof record.error.message === "string") return record.error.message;
  if (typeof record.error === "string") return record.error;
  return typeof record.message === "string" ? record.message : "";
}

/** Asks the provider which models this key can use (or, for Ollama and LM Studio, which are downloaded). */
export async function listProviderModels(provider: BYOKProviderId, apiKey: string, device?: BYOKConfig["device"]): Promise<ModelChoice[]> {
  const meta = BYOK_PROVIDERS[provider];
  if (meta.local && !device) {
    throw new AIRequestError(`${meta.shortLabel} runs on your own computer, so Folio’s server cannot reach it. Use it in the Folio desktop app as a local user.`, 400, "local_provider");
  }
  const origin = originOf(device);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LIST_TIMEOUT_MS);
  try {
    const list = meta.wire.modelList;
    if (list.format === "anthropic") return toModelChoices(provider, await listAnthropicModels(apiKey, controller.signal, device));
    const doFetch = device?.fetch ?? fetch;
    const response = await doFetch(list.url, { headers: listHeaders(provider, apiKey), signal: controller.signal, cache: "no-store" });
    const text = await response.text();
    let body: unknown = null;
    try { body = JSON.parse(text); } catch { /* not JSON: handled below */ }
    if (response.status === 404) {
      throw new AIRequestError(`${meta.shortLabel} did not offer a list of models. Pick one of the suggestions in the Model box, or type the model’s name.`, 502, "provider_no_model_list");
    }
    if (!response.ok) {
      const sentence = errorSentence(body) || redactSecrets(text.slice(0, 200), [apiKey]);
      const code = (body as { error?: { code?: unknown } } | null)?.error?.code;
      const explained = explainProviderError(provider, "", { status: response.status, message: sentence, code }, [apiKey], origin);
      throw new AIRequestError(explained.message, explained.status, explained.code);
    }
    return toModelChoices(provider, body);
  } catch (error) {
    if (error instanceof AIRequestError) throw error;
    if (controller.signal.aborted) throw new AIRequestError(`${meta.shortLabel} did not send its list of models in time. Try again.`, 504, "provider_timeout");
    const explained = explainProviderError(provider, "", error, [apiKey], origin);
    throw new AIRequestError(explained.message, explained.status, explained.code);
  } finally {
    clearTimeout(timer);
  }
}

/** Ollama and LM Studio say themselves which of the downloaded models can see pictures or think. */
async function describeLocalModels(provider: BYOKProviderId, choices: ModelChoice[], doFetch: typeof fetch): Promise<ModelInfo[]> {
  const list = BYOK_PROVIDERS[provider].wire.modelList;
  if (list.format !== "openai") return choices.map(choice => plainModel(choice.id, choice.label));
  const base = list.url.replace(/\/v1\/models$/, "");
  const signal = AbortSignal.timeout(LIST_TIMEOUT_MS);
  // These details are extras: without them the models still work, just without the attach and thinking options.
  const ask = async (url: string, init: RequestInit = {}): Promise<unknown> => {
    try {
      const response = await doFetch(url, { ...init, headers: { "Content-Type": "application/json" }, signal });
      return response.ok ? await response.json() : null;
    } catch {
      return null;
    }
  };

  if (provider === "ollama") {
    return Promise.all(choices.map(async (choice, index) => {
      const shown = index < 40 ? (await ask(`${base}/api/show`, { method: "POST", body: JSON.stringify({ model: choice.id }) })) as { capabilities?: unknown } | null : null;
      const capabilities = Array.isArray(shown?.capabilities) ? shown.capabilities : [];
      return {
        ...plainModel(choice.id, choice.label),
        images: capabilities.includes("vision"),
        thinking: capabilities.includes("thinking") ? { levels: ["off", "low", "medium", "high"] as const, budget: false } : null,
        described: capabilities.length > 0,
      } as ModelInfo;
    }));
  }

  const detail = (await ask(`${base}/api/v0/models`)) as { data?: { id?: unknown; type?: unknown }[] } | null;
  const kinds = new Map((detail?.data ?? []).map(item => [item.id, item.type]));
  return choices.map(choice => ({ ...plainModel(choice.id, choice.label), images: kinds.get(choice.id) === "vlm", described: kinds.has(choice.id) }));
}

export interface ModelListOptions {
  device?: BYOKConfig["device"];
  /** The model already chosen: always listed. */
  keep?: string;
  /** Where the model directory is read from; "off" to do without it. */
  directoryUrl?: string;
}

/** The models to choose from, newest first, each with what it can do. */
export async function listModelInfo(provider: BYOKProviderId, apiKey: string, options: ModelListOptions = {}): Promise<ModelInfo[]> {
  // Folio AI and Folio AI Lite are one fixed model each.
  if (isOnDeviceProviderId(provider)) {
    const meta = BYOK_PROVIDERS[provider];
    return meta.models.map(model => ({ ...plainModel(model.id, model.label), images: provider === "folio-ai", described: true }));
  }
  const listed = await listProviderModels(provider, apiKey, options.device);
  if (isLocalProviderId(provider)) return describeLocalModels(provider, listed, options.device?.fetch ?? fetch);
  const directory = await loadDirectory({ fetch: options.device?.fetch, url: options.directoryUrl });
  return buildModelList(provider, listed, directory, options.keep);
}
