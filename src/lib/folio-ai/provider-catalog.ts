/**
 * The AI providers Folio can use, in one place that is safe for both the browser
 * and the server (no SDKs are imported here).
 *
 * Everything that differs from one provider to another is written down here: where
 * it lives, how it wants the reply length named, how its model list is read, and
 * what a person needs to know to get a key. Adding a provider means adding one
 * entry below (and its logo to scripts/copy-provider-logos.mjs).
 *
 * The model lists here are only a fallback: the app loads the live list from the
 * provider, and what each model can do comes from @/lib/folio-ai/model-directory.
 */

export type BYOKProviderId =
  | "anthropic"
  | "openai"
  | "google"
  | "sarvam"
  | "openrouter"
  | "mistral"
  | "deepseek"
  | "zai"
  | "moonshot"
  | "qwen"
  | "minimax"
  | "xai"
  | "groq"
  | "cohere"
  | "ollama"
  | "lmstudio"
  | "folio-ai"
  | "folio-ai-lite";

/** AI apps that run on the person's own computer. */
export type LocalProviderId = "ollama" | "lmstudio";
/** Folio's own models, downloaded to and run on the person's computer by the desktop app. */
export type OnDeviceProviderId = "folio-ai" | "folio-ai-lite";
/** Providers reached over the internet. */
export type CloudProviderId = Exclude<BYOKProviderId, LocalProviderId | OnDeviceProviderId>;

/** How the provider is spoken to over the network. */
export interface ProviderWire {
  /** `anthropic` uses Anthropic's own API; everyone else speaks the OpenAI chat format. */
  protocol: "anthropic" | "openai";
  /** Address of the OpenAI-style API. Left out for OpenAI itself and for Anthropic (their SDKs know it). */
  baseURL?: string;
  /** Which field limits the length of a reply. */
  lengthField: "max_tokens" | "max_completion_tokens";
  /** Never ask for less room than this: models that think before they write need it. */
  minOutputTokens: number;
  /** For providers that count thinking toward the reply length. */
  outputMultiplier: number;
  /** Ask for token counts while streaming (`stream_options`). Off where the provider does not document it. */
  streamUsage: boolean;
  /** Extra fields this provider needs in a chat request. */
  extraBody?: Record<string, unknown>;
  /** How a thinking level is asked for (see @/lib/folio-ai/thinking). */
  thinkingStyle: "anthropic" | "effort" | "openrouter" | "switch" | "qwen" | "sarvam";
  /** Folio can send a PDF to this provider in its chat request. */
  pdfInput?: boolean;
  /** Folio can send a sound clip to this provider in its chat request. */
  audioInput?: boolean;
  /** This provider's name in the model directory; left out for apps on your own computer. */
  directoryId?: string;
  /** Where "Refresh list" reads the models from, and in which shape they come back. */
  modelList:
    | { format: "anthropic" }
    | { format: "openai"; url: string }
    | { format: "google"; url: string }
    | { format: "cohere"; url: string };
}

export interface BYOKProviderMeta {
  id: BYOKProviderId;
  /** Short name shown on the provider buttons. */
  shortLabel: string;
  label: string;
  /** The AI people know this company for ("Claude", "ChatGPT"). */
  brand: string;
  /** Shown beside the name where it matters where a company is from. */
  tag?: string;
  /** Set on the one provider Folio suggests in AI Settings. Keep every line true. */
  recommendation?: { points: string[]; privacyNote: string; privacyUrl: string; pricingUrl: string };
  /** Logo file in /public/providers, without the extension. */
  logo: string;
  /** Empty for offline apps, where the model is whatever the person has downloaded. */
  defaultModel: string;
  models: { id: string; label: string }[];
  /** Where to get a key (or, for offline apps, where to download the app). */
  keyUrl: string;
  /** The company's own website. The logos on the landing page lead here. */
  website: string;
  keyLabel: string;
  keyHint: string;
  /** Runs on the person's own computer: needs no key, and only the desktop app can reach it. */
  local?: boolean;
  /** One of Folio's own models, run by the desktop app itself (Folio AI, Folio AI Lite). Needs no key and no other app. */
  onDevice?: boolean;
  /** An extra sentence for when a key is refused, where keys from another site or region are a common mix-up. */
  authHint?: string;
  wire: ProviderWire;
}

/** Cloud providers, in the order they are offered. */
export const CLOUD_PROVIDER_IDS: BYOKProviderId[] = [
  "anthropic",
  "openai",
  "google",
  "sarvam",
  "openrouter",
  "mistral",
  "deepseek",
  "zai",
  "moonshot",
  "qwen",
  "minimax",
  "xai",
  "groq",
  "cohere",
];

/** AI apps that run on the person's own computer. Optional, and only offered in the desktop app's local mode. */
export const LOCAL_PROVIDER_IDS: BYOKProviderId[] = ["ollama", "lmstudio"];

/**
 * Folio AI and Folio AI Lite. They are not "saved keys": which one is in use is kept on the computer itself (see
 * @/lib/desktop/ondevice-choice), so they are left out of BYOK_PROVIDER_IDS, which is what Folio's server and its
 * database accept.
 */
export const ONDEVICE_PROVIDER_IDS: OnDeviceProviderId[] = ["folio-ai", "folio-ai-lite"];

export const BYOK_PROVIDER_IDS: BYOKProviderId[] = [...CLOUD_PROVIDER_IDS, ...LOCAL_PROVIDER_IDS];

export const BYOK_PROVIDERS: Record<BYOKProviderId, BYOKProviderMeta> = {
  anthropic: {
    id: "anthropic",
    shortLabel: "Anthropic",
    label: "Anthropic (Claude)",
    brand: "Claude",
    logo: "claude",
    defaultModel: "claude-sonnet-5-5",
    models: [
      { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5 — balanced default" },
      { id: "claude-haiku-5-5", label: "Claude Haiku 5.5 — fastest" },
      { id: "claude-opus-5-5", label: "Claude Opus 5.5 — most capable" },
    ],
    keyUrl: "https://console.anthropic.com/settings/keys",
    website: "https://www.anthropic.com",
    keyLabel: "console.anthropic.com",
    keyHint: "Starts with sk-ant-…",
    wire: {
      protocol: "anthropic",
      lengthField: "max_tokens",
      minOutputTokens: 256,
      outputMultiplier: 1,
      streamUsage: false,
      thinkingStyle: "anthropic",
      pdfInput: true,
      directoryId: "anthropic",
      modelList: { format: "anthropic" },
    },
  },
  openai: {
    id: "openai",
    shortLabel: "OpenAI",
    label: "OpenAI (ChatGPT)",
    brand: "ChatGPT",
    logo: "openai",
    defaultModel: "gpt-6-luna",
    models: [
      { id: "gpt-6-luna", label: "GPT-6 Luna — efficient default" },
      { id: "gpt-6.1-terra", label: "GPT-6.1 Terra — balanced" },
      { id: "gpt-6.2-sol", label: "GPT-6.2 Sol — most capable" },
    ],
    keyUrl: "https://platform.openai.com/api-keys",
    website: "https://openai.com",
    keyLabel: "platform.openai.com",
    keyHint: "Starts with sk-…",
    wire: {
      protocol: "openai",
      lengthField: "max_completion_tokens",
      minOutputTokens: 256,
      outputMultiplier: 1,
      streamUsage: true,
      thinkingStyle: "effort",
      pdfInput: true,
      audioInput: true,
      directoryId: "openai",
      modelList: { format: "openai", url: "https://api.openai.com/v1/models" },
    },
  },
  google: {
    id: "google",
    shortLabel: "Google AI Studio",
    label: "Google AI Studio (Gemini)",
    brand: "Gemini",
    logo: "gemini",
    defaultModel: "gemini-3.5-flash-lite",
    models: [
      { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash Lite — fast default" },
      { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash — most intelligent Flash" },
      { id: "gemini-4-argon", label: "Gemini 4 Argon — flagship reasoning" },
      { id: "gemini-3.1-pro-preview", label: "Gemini 3.1 Pro — advanced reasoning (preview)" },
    ],
    keyUrl: "https://aistudio.google.com/apikey",
    website: "https://ai.google.dev",
    keyLabel: "aistudio.google.com",
    keyHint: "Starts with AIza…",
    wire: {
      protocol: "openai",
      // Google AI Studio's official OpenAI-compatible endpoint.
      baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/",
      lengthField: "max_tokens",
      minOutputTokens: 4096,
      outputMultiplier: 4,
      streamUsage: true,
      thinkingStyle: "effort",
      audioInput: true,
      directoryId: "google",
      modelList: { format: "google", url: "https://generativelanguage.googleapis.com/v1beta/models?pageSize=200" },
    },
  },
  sarvam: {
    id: "sarvam",
    shortLabel: "Sarvam AI",
    label: "Sarvam AI (India)",
    brand: "Sarvam",
    tag: "Made in India",
    recommendation: {
      points: [
        "Made in India: Sarvam’s own models, with a focus on Indian languages",
        "Low cost, billed in rupees",
        "Runs on Sarvam’s servers in India, without passing your messages to an overseas model maker",
        "One key also opens other models Sarvam hosts, such as GLM and DeepSeek",
      ],
      privacyNote: "Sarvam’s privacy policy lets it use your messages to improve its models unless you switch that off in your Sarvam account.",
      privacyUrl: "https://www.sarvam.ai/privacy-policy",
      pricingUrl: "https://www.sarvam.ai/token-factory/models",
    },
    logo: "sarvam",
    defaultModel: "sarvam-105b",
    models: [
      { id: "sarvam-105b", label: "Sarvam 105B — default" },
      { id: "sarvam-105b-conversations", label: "Sarvam 105B Conversations" },
    ],
    keyUrl: "https://indus.sarvam.ai/key-management",
    website: "https://www.sarvam.ai",
    keyLabel: "indus.sarvam.ai",
    keyHint: "From your Sarvam dashboard",
    wire: {
      protocol: "openai",
      // Sarvam's current chat API. Its older /v1 address serves only a few models.
      baseURL: "https://api.sarvam.ai/v2",
      lengthField: "max_tokens",
      minOutputTokens: 4096,
      outputMultiplier: 1,
      streamUsage: true,
      thinkingStyle: "sarvam",
      directoryId: "sarvam",
      modelList: { format: "openai", url: "https://api.sarvam.ai/v2/models" },
    },
  },
  openrouter: {
    id: "openrouter",
    shortLabel: "OpenRouter",
    label: "OpenRouter (many providers)",
    brand: "OpenRouter",
    logo: "openrouter",
    defaultModel: "openai/gpt-6-luna",
    models: [
      { id: "openai/gpt-6-luna", label: "OpenAI GPT-6 Luna" },
      { id: "openai/gpt-6.2-sol", label: "OpenAI GPT-6.2 Sol" },
    ],
    keyUrl: "https://openrouter.ai/keys",
    website: "https://openrouter.ai",
    keyLabel: "openrouter.ai/keys",
    keyHint: "Starts with sk-or-…",
    wire: {
      protocol: "openai",
      baseURL: "https://openrouter.ai/api/v1",
      lengthField: "max_tokens",
      minOutputTokens: 2048,
      outputMultiplier: 2,
      streamUsage: true,
      thinkingStyle: "openrouter",
      pdfInput: true,
      audioInput: true,
      directoryId: "openrouter",
      modelList: { format: "openai", url: "https://openrouter.ai/api/v1/models" },
    },
  },
  mistral: {
    id: "mistral",
    shortLabel: "Mistral",
    label: "Mistral AI",
    brand: "Mistral",
    logo: "mistral",
    defaultModel: "mistral-small-latest",
    models: [
      { id: "mistral-small-latest", label: "Mistral Small — fast default" },
      { id: "mistral-large-4", label: "Mistral Large 4 — most capable" },
    ],
    keyUrl: "https://console.mistral.ai/api-keys",
    website: "https://mistral.ai",
    keyLabel: "console.mistral.ai",
    keyHint: "From your Mistral console",
    wire: {
      protocol: "openai",
      baseURL: "https://api.mistral.ai/v1",
      lengthField: "max_tokens",
      minOutputTokens: 256,
      outputMultiplier: 1,
      streamUsage: false,
      thinkingStyle: "effort",
      directoryId: "mistral",
      modelList: { format: "openai", url: "https://api.mistral.ai/v1/models" },
    },
  },
  deepseek: {
    id: "deepseek",
    shortLabel: "DeepSeek",
    label: "DeepSeek",
    brand: "DeepSeek",
    logo: "deepseek",
    defaultModel: "deepseek-flash",
    models: [
      { id: "deepseek-flash", label: "DeepSeek Flash — fast default" },
      { id: "deepseek-v4-pro", label: "DeepSeek V4 Pro — most capable" },
    ],
    keyUrl: "https://platform.deepseek.com/api_keys",
    website: "https://www.deepseek.com",
    keyLabel: "platform.deepseek.com",
    keyHint: "Starts with sk-…",
    wire: {
      protocol: "openai",
      baseURL: "https://api.deepseek.com",
      lengthField: "max_tokens",
      minOutputTokens: 4096,
      outputMultiplier: 2,
      streamUsage: true,
      thinkingStyle: "switch",
      directoryId: "deepseek",
      modelList: { format: "openai", url: "https://api.deepseek.com/models" },
    },
  },
  zai: {
    id: "zai",
    shortLabel: "Z.ai (GLM)",
    label: "Z.ai (GLM)",
    brand: "GLM",
    logo: "zai",
    defaultModel: "glm-5.3-flash",
    models: [
      { id: "glm-5.3-flash", label: "GLM-5.3 Flash — fast default" },
      { id: "glm-5.4", label: "GLM-5.4 — flagship" },
      { id: "glm-5.3", label: "GLM-5.3" },
      { id: "glm-4.7-flash", label: "GLM-4.7 Flash — free tier" },
    ],
    keyUrl: "https://z.ai/manage-apikey/apikey-list",
    website: "https://z.ai",
    keyLabel: "z.ai",
    keyHint: "From your z.ai account",
    authHint: "Use a key made on z.ai (keys from the Chinese site bigmodel.cn do not work here).",
    wire: {
      protocol: "openai",
      baseURL: "https://api.z.ai/api/paas/v4",
      lengthField: "max_tokens",
      minOutputTokens: 4096,
      outputMultiplier: 2,
      streamUsage: false,
      thinkingStyle: "switch",
      pdfInput: true,
      directoryId: "zai",
      modelList: { format: "openai", url: "https://api.z.ai/api/paas/v4/models" },
    },
  },
  moonshot: {
    id: "moonshot",
    shortLabel: "Kimi",
    label: "Moonshot AI (Kimi)",
    brand: "Kimi",
    logo: "kimi",
    defaultModel: "kimi-k3.1-pro",
    models: [
      { id: "kimi-k3.1-pro", label: "Kimi K3.1 Pro — default" },
      { id: "kimi-k3.1-pro-highspeed", label: "Kimi K3.1 Pro High-speed" },
      { id: "kimi-k3", label: "Kimi K3" },
    ],
    keyUrl: "https://platform.kimi.ai/console/api-keys",
    website: "https://www.kimi.com",
    keyLabel: "platform.kimi.ai",
    keyHint: "Starts with sk-…",
    authHint: "Use a key from the international Kimi platform (keys from the China platform do not work here).",
    wire: {
      protocol: "openai",
      baseURL: "https://api.moonshot.ai/v1",
      lengthField: "max_completion_tokens",
      minOutputTokens: 4096,
      outputMultiplier: 2,
      streamUsage: true,
      thinkingStyle: "switch",
      directoryId: "moonshotai",
      modelList: { format: "openai", url: "https://api.moonshot.ai/v1/models" },
    },
  },
  qwen: {
    id: "qwen",
    shortLabel: "Qwen",
    label: "Alibaba Cloud (Qwen)",
    brand: "Qwen",
    logo: "qwen",
    defaultModel: "qwen-plus",
    models: [
      { id: "qwen-plus", label: "Qwen Plus — balanced default" },
      { id: "qwen3.5-flash", label: "Qwen 3.5 Flash — fastest" },
      { id: "qwen3.8-max", label: "Qwen 3.8 Max" },
      { id: "qwen4-max", label: "Qwen 4 Max — most capable" },
    ],
    keyUrl: "https://modelstudio.console.alibabacloud.com/?tab=model#/api-key",
    website: "https://www.alibabacloud.com/en/solutions/generative-ai/qwen",
    keyLabel: "Alibaba Cloud Model Studio",
    keyHint: "Starts with sk-…",
    authHint: "Qwen keys only work in the region they were made in. Folio uses the international (Singapore) region.",
    wire: {
      protocol: "openai",
      baseURL: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
      lengthField: "max_tokens",
      minOutputTokens: 2048,
      outputMultiplier: 1,
      streamUsage: true,
      thinkingStyle: "qwen",
      directoryId: "alibaba",
      modelList: { format: "openai", url: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1/models" },
    },
  },
  minimax: {
    id: "minimax",
    shortLabel: "MiniMax",
    label: "MiniMax",
    brand: "MiniMax",
    logo: "minimax",
    defaultModel: "MiniMax-M3",
    models: [
      { id: "MiniMax-M3", label: "MiniMax M3 — default" },
      { id: "MiniMax-M3.1-Flash", label: "MiniMax M3.1 Flash — fastest" },
    ],
    keyUrl: "https://platform.minimax.io/user-center/basic-information/interface-key",
    website: "https://www.minimax.io",
    keyLabel: "platform.minimax.io",
    keyHint: "From your MiniMax account",
    authHint: "Use a key from platform.minimax.io (keys from the China platform do not work here).",
    wire: {
      protocol: "openai",
      baseURL: "https://api.minimax.io/v1",
      lengthField: "max_completion_tokens",
      minOutputTokens: 4096,
      outputMultiplier: 2,
      streamUsage: true,
      // Keeps the model's private "thinking" out of the reply.
      extraBody: { reasoning_split: true },
      thinkingStyle: "switch",
      directoryId: "minimax",
      modelList: { format: "openai", url: "https://api.minimax.io/v1/models" },
    },
  },
  xai: {
    id: "xai",
    shortLabel: "xAI (Grok)",
    label: "xAI (Grok)",
    brand: "Grok",
    logo: "grok",
    defaultModel: "grok-4.7",
    models: [{ id: "grok-4.7", label: "Grok 4.7" }],
    keyUrl: "https://console.x.ai",
    website: "https://x.ai",
    keyLabel: "console.x.ai",
    keyHint: "Starts with xai-…",
    wire: {
      protocol: "openai",
      baseURL: "https://api.x.ai/v1",
      lengthField: "max_completion_tokens",
      minOutputTokens: 4096,
      outputMultiplier: 2,
      streamUsage: true,
      thinkingStyle: "effort",
      directoryId: "xai",
      modelList: { format: "openai", url: "https://api.x.ai/v1/models" },
    },
  },
  groq: {
    id: "groq",
    shortLabel: "Groq",
    label: "Groq (fast open models)",
    brand: "Groq",
    logo: "groq",
    defaultModel: "openai/gpt-oss-120b",
    models: [
      { id: "openai/gpt-oss-120b", label: "GPT-OSS 120B — default" },
      { id: "openai/gpt-oss-20b", label: "GPT-OSS 20B — faster" },
      { id: "llama-3.3-70b-versatile", label: "Llama 3.3 70B" },
      { id: "llama-3.1-8b-instant", label: "Llama 3.1 8B — fastest" },
    ],
    keyUrl: "https://console.groq.com/keys",
    website: "https://groq.com",
    keyLabel: "console.groq.com",
    keyHint: "Starts with gsk_…",
    wire: {
      protocol: "openai",
      baseURL: "https://api.groq.com/openai/v1",
      lengthField: "max_completion_tokens",
      // Kept small on purpose: Groq's free plan also counts the room asked for against a per-minute limit.
      minOutputTokens: 2048,
      outputMultiplier: 1,
      streamUsage: true,
      thinkingStyle: "effort",
      directoryId: "groq",
      modelList: { format: "openai", url: "https://api.groq.com/openai/v1/models" },
    },
  },
  cohere: {
    id: "cohere",
    shortLabel: "Cohere",
    label: "Cohere (Command)",
    brand: "Cohere",
    logo: "cohere",
    defaultModel: "command-a-plus-05-2026",
    models: [
      { id: "command-a-plus-05-2026", label: "Command A+ — default" },
      { id: "command-a-03-2025", label: "Command A" },
    ],
    keyUrl: "https://dashboard.cohere.com/api-keys",
    website: "https://cohere.com",
    keyLabel: "dashboard.cohere.com",
    keyHint: "From your Cohere dashboard",
    wire: {
      protocol: "openai",
      // Cohere's official OpenAI-compatible endpoint.
      baseURL: "https://api.cohere.ai/compatibility/v1",
      lengthField: "max_tokens",
      minOutputTokens: 2048,
      outputMultiplier: 1,
      streamUsage: false,
      thinkingStyle: "effort",
      directoryId: "cohere",
      modelList: { format: "cohere", url: "https://api.cohere.com/v1/models?endpoint=chat&page_size=200" },
    },
  },
  ollama: {
    id: "ollama",
    shortLabel: "Ollama",
    label: "Ollama (on this computer)",
    brand: "Ollama",
    logo: "ollama",
    defaultModel: "",
    models: [],
    keyUrl: "https://ollama.com/download",
    website: "https://ollama.com",
    keyLabel: "ollama.com/download",
    keyHint: "No key needed",
    local: true,
    wire: {
      protocol: "openai",
      baseURL: "http://localhost:11434/v1",
      lengthField: "max_tokens",
      minOutputTokens: 4096,
      outputMultiplier: 1,
      streamUsage: true,
      thinkingStyle: "effort",
      modelList: { format: "openai", url: "http://localhost:11434/v1/models" },
    },
  },
  lmstudio: {
    id: "lmstudio",
    shortLabel: "LM Studio",
    label: "LM Studio (on this computer)",
    brand: "LM Studio",
    logo: "lmstudio",
    defaultModel: "",
    models: [],
    keyUrl: "https://lmstudio.ai",
    website: "https://lmstudio.ai",
    keyLabel: "lmstudio.ai",
    keyHint: "No key needed",
    local: true,
    wire: {
      protocol: "openai",
      baseURL: "http://localhost:1234/v1",
      lengthField: "max_tokens",
      minOutputTokens: 4096,
      outputMultiplier: 1,
      streamUsage: true,
      thinkingStyle: "effort",
      modelList: { format: "openai", url: "http://localhost:1234/v1/models" },
    },
  },
  "folio-ai": {
    id: "folio-ai",
    shortLabel: "Folio AI",
    label: "Folio AI (runs on this computer)",
    brand: "Folio AI",
    logo: "folio-ai",
    defaultModel: "folio-ai",
    models: [{ id: "folio-ai", label: "Folio AI — reads text and pictures" }],
    keyUrl: "https://ai.google.dev/gemma/terms",
    website: "https://github.com/PratikPrasad1813/Folio",
    keyLabel: "Gemma terms",
    keyHint: "No key needed",
    onDevice: true,
    wire: {
      protocol: "openai",
      // The address is made fresh each time Folio AI starts (see @/lib/desktop/ondevice-choice).
      lengthField: "max_tokens",
      minOutputTokens: 256,
      outputMultiplier: 1,
      streamUsage: true,
      thinkingStyle: "effort",
      modelList: { format: "openai", url: "http://127.0.0.1/v1/models" },
    },
  },
  "folio-ai-lite": {
    id: "folio-ai-lite",
    shortLabel: "Folio AI Lite",
    label: "Folio AI Lite (runs on this computer)",
    brand: "Folio AI Lite",
    logo: "folio-ai",
    defaultModel: "folio-ai-lite",
    models: [{ id: "folio-ai-lite", label: "Folio AI Lite — smaller and faster, text only" }],
    keyUrl: "https://ai.google.dev/gemma/terms",
    website: "https://github.com/PratikPrasad1813/Folio",
    keyLabel: "Gemma terms",
    keyHint: "No key needed",
    onDevice: true,
    wire: {
      protocol: "openai",
      lengthField: "max_tokens",
      minOutputTokens: 256,
      outputMultiplier: 1,
      streamUsage: true,
      thinkingStyle: "effort",
      modelList: { format: "openai", url: "http://127.0.0.1/v1/models" },
    },
  },
};

export function isBYOKProviderId(value: unknown): value is BYOKProviderId {
  return typeof value === "string" && (BYOK_PROVIDER_IDS as string[]).includes(value);
}

/** A provider reached over the internet. Folio's server accepts only these. */
export function isCloudProviderId(value: unknown): value is CloudProviderId {
  return typeof value === "string" && (CLOUD_PROVIDER_IDS as string[]).includes(value);
}

/** An AI app on the person's own computer (Ollama, LM Studio). */
export function isLocalProviderId(value: unknown): value is LocalProviderId {
  return typeof value === "string" && (LOCAL_PROVIDER_IDS as string[]).includes(value);
}

/** One of Folio's own on-computer models. Never sent to Folio's server. */
export function isOnDeviceProviderId(value: unknown): value is OnDeviceProviderId {
  return typeof value === "string" && (ONDEVICE_PROVIDER_IDS as string[]).includes(value);
}

/** Needs no key: Ollama, LM Studio, Folio AI and Folio AI Lite. */
export function isKeylessProviderId(value: unknown): boolean {
  return isLocalProviderId(value) || isOnDeviceProviderId(value);
}
