/**
 * How a chosen thinking level is put to each provider. Every provider words this
 * differently; the person only ever sees "Low", "High" and so on.
 */
import type { ThinkingRequest } from "@/lib/folio-ai/model-info";
import { BYOK_PROVIDERS, type BYOKProviderId } from "@/lib/folio-ai/provider-catalog";

/** Token budgets for providers that take a number instead of a named level. */
const BUDGETS = { low: 2_048, medium: 8_192, high: 16_384 } as const;

function budgetFor(level: ThinkingRequest["level"]): number {
  if (level === "minimal" || level === "low") return BUDGETS.low;
  if (level === "medium" || level === "on") return BUDGETS.medium;
  return BUDGETS.high;
}

/** The extra fields for a provider that speaks the OpenAI chat format. Nothing for "Auto". */
export function thinkingFields(provider: BYOKProviderId, thinking?: ThinkingRequest, model = ""): Record<string, unknown> {
  if (!thinking) return {};
  // Folio's own models on this computer take no thinking setting.
  if (BYOK_PROVIDERS[provider].onDevice) return {};
  const { level, budget } = thinking;
  switch (BYOK_PROVIDERS[provider].wire.thinkingStyle) {
    case "openrouter":
      if (level === "off") return { reasoning: { enabled: false } };
      if (level === "on") return { reasoning: { enabled: true } };
      return budget ? { reasoning: { max_tokens: budgetFor(level) } } : { reasoning: { effort: level } };
    case "switch":
      if (level === "off") return { thinking: { type: "disabled" } };
      if (level === "on" || budget) return { thinking: { type: "enabled" } };
      return { reasoning_effort: level };
    case "qwen":
      if (level === "off") return { enable_thinking: false };
      if (level === "on") return { enable_thinking: true };
      return budget
        ? { enable_thinking: true, thinking_budget: budgetFor(level) }
        : { enable_thinking: true, reasoning_effort: level };
    case "anthropic":
      return {};
    case "sarvam":
      // Sarvam's own models switch thinking off with an empty value; the others it hosts use "none".
      if (level === "off") return { reasoning_effort: model.startsWith("sarvam") ? null : "none" };
      return level === "on" ? {} : { reasoning_effort: level };
    default:
      if (level === "off") return { reasoning_effort: "none" };
      return level === "on" ? {} : { reasoning_effort: level };
  }
}

export interface AnthropicAttempt {
  params: Record<string, unknown>;
  /** Room for thinking, added to the reply limit. */
  extraTokens: number;
}

/**
 * The ways to ask Claude for a thinking level, best first. Model generations
 * differ, so when one way is refused the next is tried; the last asks for nothing.
 */
export function anthropicAttempts(thinking?: ThinkingRequest): AnthropicAttempt[] {
  const plain: AnthropicAttempt = { params: {}, extraTokens: 0 };
  if (!thinking) return [plain];
  const { level, budget } = thinking;
  const enabled = (tokens: number): AnthropicAttempt => ({ params: { thinking: { type: "enabled", budget_tokens: tokens } }, extraTokens: tokens });
  if (level === "off") return [{ params: { thinking: { type: "disabled" } }, extraTokens: 0 }, plain];
  if (budget) return [enabled(budgetFor(level)), plain];
  if (level === "on") return [{ params: { thinking: { type: "adaptive" } }, extraTokens: 0 }, enabled(budgetFor(level)), plain];
  const effort = level === "minimal" ? "low" : level;
  const roomy = level === "low" || level === "minimal" ? 0 : BUDGETS.medium;
  return [
    { params: { thinking: { type: "adaptive" }, output_config: { effort } }, extraTokens: roomy },
    { params: { output_config: { effort } }, extraTokens: roomy },
    plain,
  ];
}

/** Thinking counts toward the reply length with most providers, so harder thinking needs more room. */
export function thinkingRoom(thinking?: ThinkingRequest): number {
  if (!thinking || thinking.level === "off" || thinking.level === "minimal" || thinking.level === "low") return 1;
  return thinking.level === "xhigh" || thinking.level === "max" ? 4 : 2;
}

/** How long to wait for the first sign of life. Never past what one request may take on Folio's server. */
export function firstWordTimeout(usual: number, thinking?: ThinkingRequest): number {
  if (!thinking || thinking.level === "off" || thinking.level === "minimal" || thinking.level === "low") return usual;
  const wanted = thinking.level === "medium" || thinking.level === "on" ? usual * 1.5 : usual * 2.5;
  return Math.max(usual, Math.min(wanted, 285_000));
}
