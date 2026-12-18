/**
 * What a model can do, as Folio shows it. No SDKs here: safe for the browser and the server.
 */

/** How hard a model can be asked to think, from not at all to as much as it can. */
export const THINKING_LEVELS = ["off", "on", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
export type ThinkingLevel = (typeof THINKING_LEVELS)[number];

export const THINKING_LABELS: Record<ThinkingLevel, string> = {
  off: "Off",
  on: "On",
  minimal: "Minimal",
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra high",
  max: "Maximum",
};

export interface ThinkingSupport {
  /** The levels this model offers, lightest first. Always two or more. */
  levels: ThinkingLevel[];
  /** True when the provider takes a number of "thinking tokens" rather than a named level. */
  budget: boolean;
}

/** The level a person picked for one request. Leaving it out means "Auto": the model's usual behaviour. */
export interface ThinkingRequest {
  level: ThinkingLevel;
  budget?: boolean;
}

export interface ModelInfo {
  id: string;
  label: string;
  /** YYYY-MM-DD when known. */
  released: string | null;
  images: boolean;
  pdf: boolean;
  audio: boolean;
  thinking: ThinkingSupport | null;
  /** The provider has announced that this model is going away. */
  retiring: boolean;
  /** False when nothing is known about the model beyond its name. */
  described: boolean;
}

export function isThinkingLevel(value: unknown): value is ThinkingLevel {
  return typeof value === "string" && (THINKING_LEVELS as readonly string[]).includes(value);
}

/** Reads the thinking choice sent with a request. Anything unexpected means "Auto". */
export function readThinking(value: unknown): ThinkingRequest | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = value as { level?: unknown; budget?: unknown };
  if (!isThinkingLevel(record.level)) return undefined;
  return { level: record.level, ...(record.budget === true ? { budget: true } : {}) };
}

/** A model Folio knows nothing about yet: it can chat, and nothing extra is offered. */
export function plainModel(id: string, label = id): ModelInfo {
  return { id, label, released: null, images: false, pdf: false, audio: false, thinking: null, retiring: false, described: false };
}

/**
 * The listed model a saved name points to. Providers give the same model a plain
 * name, a dated one and sometimes a "latest" one, and any of them may be saved.
 */
export function findListedModel(list: ModelInfo[], id: string): ModelInfo | undefined {
  const exact = list.find(model => model.id === id);
  if (exact) return exact;
  const plain = (value: string) => value.replace(/:latest$/, "").replace(/-latest$/, "");
  const dateless = (value: string) => value.replace(/-(\d{4}-\d{2}-\d{2}|\d{8})$/, "");
  return list.find(model => plain(model.id) === plain(id) || dateless(model.id) === id || model.id === dateless(id));
}

/** True when the saved model has left the provider's list and should be replaced. */
export function modelHasGone(list: ModelInfo[], id: string): boolean {
  // An empty list means the question could not be answered, and "latest" names are often left off lists.
  return list.length > 0 && !/[-:]latest$/.test(id) && !findListedModel(list, id);
}
