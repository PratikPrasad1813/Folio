import test from "node:test";
import assert from "node:assert/strict";
import { anthropicAttempts, firstWordTimeout, thinkingFields, thinkingRoom } from "@/lib/folio-ai/thinking";

test("Auto asks for nothing", () => {
  assert.deepEqual(thinkingFields("openai"), {});
  assert.deepEqual(anthropicAttempts(), [{ params: {}, extraTokens: 0 }]);
});

test("each provider is asked in its own words", () => {
  assert.deepEqual(thinkingFields("openai", { level: "off" }), { reasoning_effort: "none" });
  assert.deepEqual(thinkingFields("xai", { level: "high" }), { reasoning_effort: "high" });
  assert.deepEqual(thinkingFields("openrouter", { level: "medium" }), { reasoning: { effort: "medium" } });
  assert.deepEqual(thinkingFields("openrouter", { level: "off" }), { reasoning: { enabled: false } });
  assert.deepEqual(thinkingFields("zai", { level: "off" }), { thinking: { type: "disabled" } });
  assert.deepEqual(thinkingFields("deepseek", { level: "max" }), { reasoning_effort: "max" });
  assert.deepEqual(thinkingFields("qwen", { level: "low", budget: true }), { enable_thinking: true, thinking_budget: 2048 });
});

test("Claude is asked the newest way first, then more simply, then not at all", () => {
  const attempts = anthropicAttempts({ level: "xhigh" });
  assert.deepEqual(attempts.map(attempt => attempt.params), [
    { thinking: { type: "adaptive" }, output_config: { effort: "xhigh" } },
    { output_config: { effort: "xhigh" } },
    {},
  ]);
  assert.deepEqual(anthropicAttempts({ level: "medium", budget: true })[0], { params: { thinking: { type: "enabled", budget_tokens: 8192 } }, extraTokens: 8192 });
});

test("harder thinking gets more room and more patience, within the server's limit", () => {
  assert.equal(thinkingRoom({ level: "low" }), 1);
  assert.equal(thinkingRoom({ level: "max" }), 4);
  assert.equal(firstWordTimeout(120_000), 120_000);
  assert.equal(firstWordTimeout(120_000, { level: "max" }), 285_000);
});
