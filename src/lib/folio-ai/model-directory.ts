/**
 * The model directory: which models accept pictures or files, which have thinking
 * levels, and which are being retired.
 *
 * None of that is written into Folio. It is read from models.dev, a free, openly
 * maintained list (MIT licence, github.com/anomalyco/models.dev), so a new model
 * gets the right options without a new version of Folio. Which models a key can
 * actually use still comes from the provider itself.
 *
 * Only a plain list is downloaded: no key, no account and nothing about the person
 * is sent. If it cannot be read, Folio AI keeps working; it just offers no extra
 * options for models it knows nothing about.
 */
import { BYOK_PROVIDERS, BYOK_PROVIDER_IDS, type BYOKProviderId } from "@/lib/folio-ai/provider-catalog";
import { plainModel, type ModelInfo, type ThinkingLevel, type ThinkingSupport, THINKING_LEVELS } from "@/lib/folio-ai/model-info";

export const DEFAULT_DIRECTORY_URL = "https://models.dev/api.json";

const FRESH_FOR_MS = 6 * 60 * 60 * 1000;
const RETRY_AFTER_MS = 5 * 60 * 1000;
const TIMEOUT_MS = 8_000;
const MAX_CHARACTERS = 30_000_000;

type ReasoningOption = { type: "toggle" } | { type: "effort"; values: unknown[] } | { type: "budget_tokens" };

export interface DirectoryModel {
  id: string;
  name: string;
  released: string | null;
  deprecated: boolean;
  inputs: string[];
  outputs: string[];
  reasoning: boolean;
  reasoningOptions: ReasoningOption[];
}

export type Directory = Map<BYOKProviderId, Map<string, DirectoryModel>>;

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function readModel(key: string, value: unknown): DirectoryModel | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const modalities = (record.modalities ?? {}) as { input?: unknown; output?: unknown };
  return {
    id: typeof record.id === "string" && record.id ? record.id : key,
    name: typeof record.name === "string" && record.name ? record.name : key,
    released: typeof record.release_date === "string" ? record.release_date : null,
    deprecated: record.status === "deprecated",
    inputs: strings(modalities.input),
    outputs: strings(modalities.output),
    reasoning: record.reasoning === true,
    reasoningOptions: Array.isArray(record.reasoning_options)
      ? (record.reasoning_options.filter(option => option && typeof option === "object") as ReasoningOption[])
      : [],
  };
}

/** Keeps only the providers Folio offers, so the rest of the file does not stay in memory. */
export function parseDirectory(json: unknown): Directory {
  const directory: Directory = new Map();
  if (!json || typeof json !== "object") return directory;
  const providers = json as Record<string, { models?: Record<string, unknown> } | undefined>;
  for (const id of BYOK_PROVIDER_IDS) {
    const source = BYOK_PROVIDERS[id].wire.directoryId;
    const models = source ? providers[source]?.models : undefined;
    if (!models || typeof models !== "object") continue;
    const kept = new Map<string, DirectoryModel>();
    for (const [key, value] of Object.entries(models)) {
      const model = readModel(key, value);
      if (model) kept.set(model.id, model);
    }
    if (kept.size) directory.set(id, kept);
  }
  return directory;
}

interface Cached { at: number; directory: Directory | null; failedAt: number }
const cache = new Map<string, Cached>();
const loading = new Map<string, Promise<Directory | null>>();

export interface LoadOptions {
  /** The desktop app passes its own `fetch`; the server uses the built-in one. */
  fetch?: typeof fetch;
  /** "off" switches the directory off (for a server that may not call out). */
  url?: string;
}

/** The directory, from memory when it is recent. Never throws: null means "nothing is known". */
export async function loadDirectory(options: LoadOptions = {}): Promise<Directory | null> {
  const url = options.url || DEFAULT_DIRECTORY_URL;
  if (url === "off") return null;
  const entry = cache.get(url);
  const now = Date.now();
  if (entry?.directory && now - entry.at < FRESH_FOR_MS) return entry.directory;
  if (entry && entry.failedAt && now - entry.failedAt < RETRY_AFTER_MS) return entry.directory;

  let pending = loading.get(url);
  if (!pending) {
    pending = (async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
      try {
        const response = await (options.fetch ?? fetch)(url, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const text = await response.text();
        if (text.length > MAX_CHARACTERS) throw new Error("the list is too large");
        const directory = parseDirectory(JSON.parse(text));
        if (!directory.size) throw new Error("the list holds none of Folio's providers");
        cache.set(url, { at: Date.now(), directory, failedAt: 0 });
        return directory;
      } catch (error) {
        console.warn("[folio-ai] could not read the model directory:", error instanceof Error ? error.message : String(error));
        // An older copy is better than none.
        const older = cache.get(url)?.directory ?? null;
        cache.set(url, { at: cache.get(url)?.at ?? 0, directory: older, failedAt: Date.now() });
        return older;
      } finally {
        clearTimeout(timer);
        loading.delete(url);
      }
    })();
    loading.set(url, pending);
  }
  return pending;
}

/** For tests. */
export function forgetDirectory(): void {
  cache.clear();
  loading.clear();
}

/** "claude-sonnet-5-20260101" and "gpt-5-2025-08-07" are dated copies of a model. */
const SNAPSHOT = /-(?:\d{8}|\d{4}-\d{2}-\d{2})$/;

export function lookupModel(directory: Directory | null, provider: BYOKProviderId, id: string): DirectoryModel | null {
  const models = directory?.get(provider);
  if (!models) return null;
  return models.get(id) ?? models.get(id.replace(SNAPSHOT, "")) ?? (provider === "openrouter" ? models.get(id.replace(/:[a-z]+$/, "")) ?? null : null);
}

/** The thinking levels a model offers, or null when there is nothing to choose. */
export function thinkingFrom(model: DirectoryModel): ThinkingSupport | null {
  if (!model.reasoning) return null;
  const options = model.reasoningOptions;
  const effort = options.find((option): option is Extract<ReasoningOption, { type: "effort" }> => option.type === "effort");
  const toggle = options.some(option => option.type === "toggle");
  const budget = options.some(option => option.type === "budget_tokens");
  const named = (effort?.values ?? [])
    .map(value => (value === "none" ? "off" : value))
    .filter((value): value is ThinkingLevel => typeof value === "string" && (THINKING_LEVELS as readonly string[]).includes(value));

  let levels: ThinkingLevel[] = [];
  let usesBudget = false;
  if (named.length) levels = toggle ? ["off", ...named] : named;
  else if (budget) {
    levels = toggle ? ["off", "low", "medium", "high"] : ["low", "medium", "high"];
    usesBudget = true;
  } else if (toggle) levels = ["off", "on"];

  const ordered = THINKING_LEVELS.filter(level => levels.includes(level));
  return ordered.length >= 2 ? { levels: ordered, budget: usesBudget } : null;
}

/** Everything Folio shows about one model: what the model can do, limited to what Folio can send this provider. */
export function describeModel(directory: Directory | null, provider: BYOKProviderId, id: string, label = id): ModelInfo {
  const known = lookupModel(directory, provider, id);
  if (!known) return plainModel(id, label);
  const { wire } = BYOK_PROVIDERS[provider];
  return {
    id,
    label: label === id ? known.name : label,
    released: known.released,
    images: known.inputs.includes("image"),
    pdf: wire.pdfInput === true && known.inputs.includes("pdf"),
    audio: wire.audioInput === true && known.inputs.includes("audio"),
    thinking: thinkingFrom(known),
    retiring: known.deprecated,
    described: true,
  };
}

/** A model that answers in words. Picture, speech and search-index models are not offered. */
function chats(model: DirectoryModel | null): boolean {
  if (!model || !model.outputs.length) return true;
  return model.outputs.includes("text") && !/embed|rerank|moderation|whisper|transcribe|-tts/i.test(model.id);
}

export interface ListedModel { id: string; label: string; created?: string | null }

/**
 * The list a person picks from: what the provider offers for this key right now,
 * newest first, without models being retired or dated copies of another entry.
 * `keep` is the model already chosen: it is always listed, marked if it is retiring.
 */
export function buildModelList(provider: BYOKProviderId, listed: ListedModel[], directory: Directory | null, keep?: string): ModelInfo[] {
  const ids = new Set(listed.map(item => item.id));
  const models: ModelInfo[] = [];
  for (const item of listed) {
    const chosen = item.id === keep;
    const known = lookupModel(directory, provider, item.id);
    if (!chosen) {
      if (!chats(known) || known?.deprecated) continue;
      if (SNAPSHOT.test(item.id) && ids.has(item.id.replace(SNAPSHOT, ""))) continue;
    }
    const info = describeModel(directory, provider, item.id, item.label);
    models.push({ ...info, released: info.released ?? item.created ?? null });
  }
  return models.sort((a, b) => (b.released ?? "").localeCompare(a.released ?? "") || a.id.localeCompare(b.id));
}
