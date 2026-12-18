import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { buildModelList, describeModel, forgetDirectory, loadDirectory, parseDirectory, thinkingFrom } from "@/lib/folio-ai/model-directory";
import { findListedModel, modelHasGone, plainModel } from "@/lib/folio-ai/model-info";
import { toModelChoices } from "@/lib/folio-ai/provider-check";

/** The same shape models.dev publishes, cut down to what Folio reads. */
function entry(extra: Record<string, unknown>) {
  return { release_date: "2026-01-01", reasoning: false, modalities: { input: ["text"], output: ["text"] }, ...extra };
}

const SAMPLE = {
  openai: {
    models: {
      "gpt-new": entry({ id: "gpt-new", name: "GPT New", release_date: "2026-09-01", reasoning: true, reasoning_options: [{ type: "effort", values: ["none", "low", "high"] }], modalities: { input: ["text", "image", "pdf"], output: ["text"] } }),
      "gpt-old": entry({ id: "gpt-old", name: "GPT Old", release_date: "2024-07-18", status: "deprecated", modalities: { input: ["text", "image"], output: ["text"] } }),
      "gpt-plain": entry({ id: "gpt-plain", name: "GPT Plain", release_date: "2025-05-01" }),
      "gpt-draw": entry({ id: "gpt-draw", name: "GPT Draw", modalities: { input: ["text"], output: ["image"] } }),
    },
  },
  google: { models: { "gemini-new": entry({ id: "gemini-new", name: "Gemini New", modalities: { input: ["text", "image", "audio", "pdf"], output: ["text"] } }) } },
  "someone-else": { models: { x: entry({ id: "x" }) } },
};

const listed = (...ids: string[]) => ids.map(id => ({ id, label: id }));

afterEach(() => forgetDirectory());

test("only Folio's providers are kept, under Folio's names", () => {
  const directory = parseDirectory(SAMPLE);
  assert.deepEqual([...directory.keys()].sort(), ["google", "openai"]);
});

test("retired and non-chat models drop off the list, and the newest comes first", () => {
  const models = buildModelList("openai", listed("gpt-old", "gpt-plain", "gpt-new", "gpt-draw"), parseDirectory(SAMPLE));
  assert.deepEqual(models.map(model => model.id), ["gpt-new", "gpt-plain"]);
});

test("the model already chosen stays listed, marked as retiring", () => {
  const models = buildModelList("openai", listed("gpt-old", "gpt-new"), parseDirectory(SAMPLE), "gpt-old");
  assert.equal(models.find(model => model.id === "gpt-old")?.retiring, true);
});

test("a model released after the directory was read is still listed, with nothing extra offered", () => {
  const [model] = buildModelList("openai", [{ id: "gpt-brand-new", label: "gpt-brand-new", created: "2026-12-01" }], parseDirectory(SAMPLE));
  assert.deepEqual([model.id, model.images, model.thinking, model.described, model.released], ["gpt-brand-new", false, null, false, "2026-12-01"]);
});

test("dated copies are hidden when the plain name is offered", () => {
  const models = buildModelList("openai", listed("gpt-new", "gpt-new-2026-09-01"), parseDirectory(SAMPLE));
  assert.deepEqual(models.map(model => model.id), ["gpt-new"]);
  assert.equal(describeModel(parseDirectory(SAMPLE), "openai", "gpt-new-2026-09-01").images, true);
});

test("files are offered only when the model takes them and Folio can send them to that provider", () => {
  const directory = parseDirectory(SAMPLE);
  const openai = describeModel(directory, "openai", "gpt-new");
  assert.deepEqual([openai.images, openai.pdf, openai.audio], [true, true, false]);
  const google = describeModel(directory, "google", "gemini-new");
  assert.deepEqual([google.images, google.pdf, google.audio], [true, false, true], "no PDF: Google's chat format has no place for one");
});

test("thinking levels come out as the model offers them", () => {
  const base = { id: "m", name: "m", released: null, deprecated: false, inputs: [], outputs: ["text"], reasoning: true };
  assert.deepEqual(thinkingFrom({ ...base, reasoningOptions: [{ type: "effort", values: ["none", "high", "low"] }] }), { levels: ["off", "low", "high"], budget: false });
  assert.deepEqual(thinkingFrom({ ...base, reasoningOptions: [{ type: "toggle" }] }), { levels: ["off", "on"], budget: false });
  assert.deepEqual(thinkingFrom({ ...base, reasoningOptions: [{ type: "toggle" }, { type: "budget_tokens" }] }), { levels: ["off", "low", "medium", "high"], budget: true });
  assert.equal(thinkingFrom({ ...base, reasoningOptions: [] }), null, "always thinks: nothing to choose");
  assert.equal(thinkingFrom({ ...base, reasoning: false, reasoningOptions: [{ type: "toggle" }] }), null);
});

test("an unreachable directory never breaks anything", async () => {
  const failing = (async () => { throw new TypeError("fetch failed"); }) as unknown as typeof fetch;
  assert.equal(await loadDirectory({ fetch: failing, url: "https://example.invalid/a" }), null);
  assert.equal(await loadDirectory({ url: "off" }), null);
});

test("the directory is read once and then remembered", async () => {
  let calls = 0;
  const answering = (async () => { calls++; return new Response(JSON.stringify(SAMPLE)); }) as unknown as typeof fetch;
  await loadDirectory({ fetch: answering, url: "https://example.invalid/b" });
  await loadDirectory({ fetch: answering, url: "https://example.invalid/b" });
  assert.equal(calls, 1);
});

test("a provider's own dates are read, and junk dates ignored", () => {
  const choices = toModelChoices("openai", { data: [{ id: "gpt-6", created: 1_790_000_000 }, { id: "gpt-5", created: 0 }] });
  assert.equal(choices.find(choice => choice.id === "gpt-6")?.created, "2026-09-21");
  assert.equal(choices.find(choice => choice.id === "gpt-5")?.created, undefined);
});

test("a saved model is recognised under its dated and latest names", () => {
  const list = [plainModel("claude-sonnet-5-20260101"), plainModel("mistral-small-2509"), plainModel("llama3:latest")];
  assert.equal(modelHasGone(list, "claude-sonnet-5"), false);
  assert.equal(modelHasGone(list, "llama3"), false);
  assert.equal(modelHasGone(list, "mistral-small-latest"), false);
  assert.equal(modelHasGone(list, "mistral-small-2506"), true);
  assert.equal(modelHasGone([], "anything"), false);
  assert.equal(findListedModel(list, "llama3")?.id, "llama3:latest");
});
