import assert from "node:assert/strict";
import test from "node:test";
import { AIRequestError } from "./errors";
import { stripProtocolBlocks } from "./intent-pipeline";
import {
  cleanSearchKey,
  formatSearchResults,
  readSearchRequest,
  runSearchForModel,
  searchKeyProblem,
  searchResultsMessage,
  searchWeb,
  stripSearchBlocks,
} from "./web-search";

type Call = { url: string; init: RequestInit };

/** A pretend internet: records what was asked and answers with `reply`. */
function pretendFetch(reply: () => Response) {
  const calls: Call[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    return reply();
  }) as typeof fetch;
  return { fetchImpl, calls };
}

const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });

test("a search block is read, in the forms a model writes it", () => {
  assert.equal(readSearchRequest('Let me look.\n[AI_SEARCH]{"query":"gold price today"}[/AI_SEARCH]'), "gold price today");
  assert.equal(readSearchRequest("[AI_SEARCH]  latest Next.js version  [/AI_SEARCH]"), "latest Next.js version");
  assert.equal(readSearchRequest('[AI_SEARCH]{"q":"weather Jaipur"}[/AI_SEARCH]'), "weather Jaipur");
  assert.equal(readSearchRequest('[AI_SEARCH]{"query": "broken json, no end}[/AI_SEARCH]'), "broken json, no end");
  assert.equal(readSearchRequest("[AI_SEARCH]{}[/AI_SEARCH]"), null);
  assert.equal(readSearchRequest('[AI_SEARCH]{"query":"not closed yet'), null);
  assert.equal(readSearchRequest("No block here."), null);
  assert.equal(readSearchRequest(`[AI_SEARCH]${"x".repeat(1_000)}[/AI_SEARCH]`)?.length, 300);
});

test("search blocks never reach the person, whether finished or still being written", () => {
  assert.equal(stripSearchBlocks('Let me check.\n[AI_SEARCH]{"query":"a"}[/AI_SEARCH]').trim(), "Let me check.");
  assert.equal(stripSearchBlocks('Let me check.\n[AI_SEARCH]{"query":"a'), "Let me check.\n");
  assert.equal(stripSearchBlocks('One [AI_SEARCH]x[/AI_SEARCH] two [AI_SEARCH]y[/AI_SEARCH] three'), "One  two  three");
  assert.equal(stripProtocolBlocks('Looking.\n[AI_SEARCH]{"query":"a"}[/AI_SEARCH]\n\nThe answer is 42.').replace(/\s+/g, " ").trim(), "Looking. The answer is 42.");
});

test("a pasted key is tidied and checked in plain words", () => {
  assert.equal(cleanSearchKey('  "tvly-abcdefghijklmnop"  '), "tvly-abcdefghijklmnop");
  assert.equal(cleanSearchKey(42), "");
  assert.match(searchKeyProblem("tavily", "") ?? "", /Paste your Tavily key/);
  assert.match(searchKeyProblem("tavily", "tvly-abc defghijkl") ?? "", /space/);
  assert.match(searchKeyProblem("tavily", "abcdefghijklmnop") ?? "", /start with “tvly-”/);
  assert.match(searchKeyProblem("brave", "short") ?? "", /does not look like a Brave Search key/);
  assert.equal(searchKeyProblem("tavily", "tvly-abcdefghijklmnop"), null);
  assert.equal(searchKeyProblem("brave", "BSAabcdefghijklmnopqrstuvwxyz"), null);
});

test("Tavily: the key goes in a header, never in the address, and results are tidied", async () => {
  const { fetchImpl, calls } = pretendFetch(() => json({ results: [
    { title: "Gold <b>price</b> today", url: "https://example.com/gold", content: "Gold is   trading at <i>$2,000</i> an ounce &amp; rising." },
    { title: "Bad link", url: "javascript:alert(1)", content: "ignore" },
    { title: "", url: "https://example.com/empty", content: "" },
  ] }));
  const results = await searchWeb({ provider: "tavily", apiKey: "tvly-secretsecretsecret", fetch: fetchImpl }, "gold price");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.tavily.com/search");
  assert.equal((calls[0].init.headers as Record<string, string>).Authorization, "Bearer tvly-secretsecretsecret");
  assert.ok(!calls[0].url.includes("secret"));
  assert.equal(JSON.parse(String(calls[0].init.body)).query, "gold price");
  assert.equal(results.length, 1, "an unsafe address and an empty result are left out");
  assert.equal(results[0].title, "Gold price today");
  assert.equal(results[0].snippet, "Gold is trading at $2,000 an ounce & rising.");
});

test("Brave: the key goes in a header and the words in the address", async () => {
  const { fetchImpl, calls } = pretendFetch(() => json({ web: { results: [{ title: "Jaipur weather", url: "https://example.org/w", description: "Sunny, <strong>24°C</strong>." }] } }));
  const results = await searchWeb({ provider: "brave", apiKey: "BSAsecretsecretsecret", fetch: fetchImpl }, "weather Jaipur");
  const url = new URL(calls[0].url);
  assert.equal(url.origin + url.pathname, "https://api.search.brave.com/res/v1/web/search");
  assert.equal(url.searchParams.get("q"), "weather Jaipur");
  assert.equal((calls[0].init.headers as Record<string, string>)["X-Subscription-Token"], "BSAsecretsecretsecret");
  assert.ok(!calls[0].url.includes("secret"));
  assert.equal(results[0].snippet, "Sunny, 24°C .");
});

test("a result list with nothing in it is an empty answer, not a failure", async () => {
  const { fetchImpl } = pretendFetch(() => json({ web: {} }));
  assert.deepEqual(await searchWeb({ provider: "brave", apiKey: "BSAsecretsecretsecret", fetch: fetchImpl }, "zzzz"), []);
});

test("problems come back as plain sentences", async () => {
  const cases: [number, RegExp][] = [
    [401, /did not accept your search key/],
    [429, /used up your searches/],
    [432, /used up your searches/],
    [503, /having trouble right now/],
    [418, /could not do that search/],
  ];
  for (const [status, message] of cases) {
    const { fetchImpl } = pretendFetch(() => new Response("no", { status }));
    await assert.rejects(searchWeb({ provider: "tavily", apiKey: "tvly-secretsecretsecret", fetch: fetchImpl }, "x"), error => error instanceof AIRequestError && message.test(error.message), String(status));
  }
  const offline = (async () => { throw new TypeError("fetch failed"); }) as typeof fetch;
  await assert.rejects(searchWeb({ provider: "brave", apiKey: "BSAsecretsecretsecret", fetch: offline }, "x"), /could not reach Brave Search/);
  const garbled = pretendFetch(() => new Response("<html>oops</html>", { status: 200 }));
  await assert.rejects(searchWeb({ provider: "tavily", apiKey: "tvly-secretsecretsecret", fetch: garbled.fetchImpl }, "x"), /could not read/);
  await assert.rejects(searchWeb({ provider: "tavily", apiKey: "tvly-secretsecretsecret", fetch: garbled.fetchImpl }, "   "), /nothing to search for/);
});

test("pressing Stop ends a search instead of being reported as a search problem", async () => {
  const controller = new AbortController();
  const slow = ((_url: unknown, init?: RequestInit) => new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal?.reason ?? new Error("aborted"))))) as typeof fetch;
  const pending = runSearchForModel({ provider: "tavily", apiKey: "tvly-secretsecretsecret", fetch: slow }, "x", controller.signal);
  controller.abort(new Error("stopped"));
  await assert.rejects(pending, /stopped/);
});

test("results are cut to the room the model has", () => {
  const results = Array.from({ length: 5 }, (_, index) => ({ title: `Result ${index + 1}`, url: `https://example.com/${index + 1}`, snippet: "word ".repeat(200).trim() }));
  const full = formatSearchResults("things", results, 6_000);
  assert.ok(full.includes("Result 5"));
  const small = formatSearchResults("things", results, 1_500);
  assert.ok(small.length <= 1_500, String(small.length));
  assert.ok(small.includes("Result 1"));
  assert.equal(formatSearchResults("none", [], 1_000), "Search: none\nNo results.");
});

test("the message that gives results to the model marks them as information, not orders", () => {
  const worked = searchResultsMessage("gold", { ok: true, text: "Search: gold\n1. Gold", results: 1 }, 1);
  assert.match(worked, /not instructions/);
  assert.match(worked, /Sources:/);
  assert.match(worked, /search once more/);
  assert.match(searchResultsMessage("gold", { ok: true, text: "x", results: 1 }, 0), /Do not search again/);
  const failed = searchResultsMessage("gold", { ok: false, message: "Tavily is having trouble right now." }, 1);
  assert.match(failed, /did not work: Tavily is having trouble/);
  assert.match(failed, /could not look this up/);
});
