import test from "node:test";
import assert from "node:assert/strict";
import { openAIChatLimits, streamBYOKChat } from "@/lib/folio-ai/byok-service";
import { listProviderModels, toModelChoices } from "@/lib/folio-ai/provider-check";
import { explainProviderError, redactSecrets } from "@/lib/folio-ai/provider-errors";
import { BYOK_PROVIDERS, isCloudProviderId } from "@/lib/folio-ai/provider-catalog";
import { thinkingFields } from "@/lib/folio-ai/thinking";

// Put together when the test runs, so nothing shaped like a key sits in the source.
const key = ["sk", "_", "exampleNotARealKey1234567890"].join("");

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

test("Sarvam is a cloud provider on its current chat address", () => {
  assert.equal(isCloudProviderId("sarvam"), true);
  assert.equal(BYOK_PROVIDERS.sarvam.wire.baseURL, "https://api.sarvam.ai/v2");
  assert.deepEqual(openAIChatLimits("sarvam", "sarvam-105b", 2_000), { max_tokens: 4096 });
});

test("thinking is switched off the way each model on Sarvam expects", () => {
  assert.deepEqual(thinkingFields("sarvam", { level: "off" }, "sarvam-105b"), { reasoning_effort: null });
  assert.deepEqual(thinkingFields("sarvam", { level: "off" }, "deepseekv4.1-flash-1017"), { reasoning_effort: "none" });
  assert.deepEqual(thinkingFields("sarvam", { level: "high" }, "sarvam-105b"), { reasoning_effort: "high" });
});

test("only chat models are listed, and locked ones say so", () => {
  const choices = toModelChoices("sarvam", {
    data: [
      { id: "sarvam-105b", type: "chat", access: "standard" },
      { id: "sarvam-prism", type: "decision" },
      { id: "clef", type: "decision" },
      { id: "embeddinggemma-2", type: "embedding" },
      { id: "kimi-k3.1-pro", type: "chat", access: "provisioned" },
    ],
  });
  assert.deepEqual(choices.map(choice => choice.id), ["kimi-k3.1-pro", "sarvam-105b"]);
  assert.match(choices[0].label, /ask Sarvam for access/);
});

test("the model list is asked for with both of Sarvam's headers", async () => {
  let sent: Headers | null = null;
  const fetchStub = (async (_url: unknown, init?: RequestInit) => {
    sent = new Headers(init?.headers);
    return json({ data: [{ id: "sarvam-105b", type: "chat" }] });
  }) as typeof fetch;
  const models = await listProviderModels("sarvam", key, { fetch: fetchStub });
  assert.equal(models[0].id, "sarvam-105b");
  assert.equal(sent!.get("api-subscription-key"), key);
  assert.equal(sent!.get("authorization"), `Bearer ${key}`);
});

test("a wrong key is called a wrong key even though Sarvam answers 403", async () => {
  const fetchStub = (async () => json({ error: { message: "Request refused", code: "invalid_api_key_error" } }, 403)) as typeof fetch;
  await assert.rejects(listProviderModels("sarvam", key, { fetch: fetchStub }), /did not accept this API key/);
  assert.equal(explainProviderError("sarvam", "sarvam-105b", { status: 403, message: "Not allowed", code: "invalid_api_key_error" }).code, "provider_auth_error");
});

test("Sarvam keys are never repeated back", () => {
  assert.equal(redactSecrets(`bad key ${key}`), "bad key …");
  assert.equal(redactSecrets("the task_management_setting_name stays"), "the task_management_setting_name stays");
});

test("a plan with a smaller reply limit gets a shorter reply instead of an error", async () => {
  const asked: number[] = [];
  const fetchStub = (async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { max_tokens: number };
    asked.push(body.max_tokens);
    if (body.max_tokens > 4096) return json({ error: { message: "Value too high for your plan", param: "max_tokens" } }, 400);
    const chunk = { id: "1", object: "chat.completion.chunk", created: 1, model: "sarvam-105b", choices: [{ index: 0, delta: { content: "ready" }, finish_reason: null }] };
    return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, { headers: { "Content-Type": "text/event-stream" } });
  }) as typeof fetch;
  let reply = "";
  await streamBYOKChat(
    { provider: "sarvam", model: "sarvam-105b", apiKey: key, device: { fetch: fetchStub } },
    { messages: [{ role: "user", content: "Hello" }], signal: new AbortController().signal, maxOutputTokens: 8_192, onToken: token => { reply += token; } },
  );
  assert.equal(reply, "ready");
  assert.deepEqual(asked, [8192, 4096]);
});
