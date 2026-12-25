import assert from "node:assert/strict";
import test, { mock } from "node:test";
import type { StreamChatMessage, streamBYOKChat } from "./byok-service";
import { analyseReply, planBlockFrom, stripProtocolBlocks } from "./intent-pipeline";
import { partialPlanNote, REPAIR_FAILED_NOTE, runReply, SEARCH_UNANSWERED_NOTE, SEARCH_USED_UP_NOTE, type ReplyRun } from "./reply-stream";
import { AI_SEARCH_CLOSE, AI_SEARCH_OPEN, type SearchOutcome } from "./web-search";

mock.method(console, "info", () => undefined);
mock.method(console, "warn", () => undefined);

const TASK_ID = "3f2a1b4c-5d6e-4f70-8a9b-0c1d2e3f4a5b";
const MADE_UP_ID = "9a8b7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d";

const MESSAGES: StreamChatMessage[] = [
  { role: "system", content: `Workspace snapshot\n- [${TASK_ID}] Revise algebra` },
  { role: "user", content: "Plan my maths revision" },
];

const task = (title: string, extra: Record<string, unknown> = {}) => ({ id: "create_task", params: { title, ...extra } });
const reply = (steps: unknown[], lead = "Here is the plan.") => `${lead}\n${planBlockFrom(steps)}`;

/** A pretend AI provider that gives these replies, one for each time it is asked. An Error is a failed request. */
function pretendProvider(replies: (string | Error)[]) {
  const asked: StreamChatMessage[][] = [];
  const stream = (async (_config, options) => {
    asked.push(options.messages);
    const next = replies.shift();
    if (next === undefined) throw new Error("The test did not expect another request.");
    if (next instanceof Error) throw next;
    // a few words at a time, like a real stream
    for (let at = 0; at < next.length; at += 40) options.onToken(next.slice(at, at + 40));
  }) as typeof streamBYOKChat;
  return { stream, asked };
}

async function run(replies: (string | Error)[], options: { resuming?: boolean; messages?: StreamChatMessage[]; search?: ReplyRun["search"] } = {}) {
  const provider = pretendProvider(replies);
  const events: Record<string, unknown>[] = [];
  await runReply({
    config: { provider: "openai", apiKey: "test", model: "test" },
    stream: provider.stream,
    messages: options.messages ?? MESSAGES,
    search: options.search,
    resuming: options.resuming ?? false,
    controller: new AbortController(),
    firstTokenTimeoutMs: 5_000,
    taskId: "task-1",
    send: payload => events.push(payload),
  });
  const replaced = events.filter(event => event.type === "replace").map(event => String(event.text));
  return { events, asked: provider.asked, final: replaced.length ? replaced[replaced.length - 1] : null, replaced };
}

test("a good reply is passed on as it is, with no second request", async () => {
  const { asked, final, events } = await run([reply([task("Revise algebra")])]);
  assert.equal(asked.length, 1);
  assert.equal(final, null);
  assert.ok(events.some(event => event.type === "token"));
  assert.ok(!events.some(event => event.type === "error"));
});

test("one bad step: only that step is asked for again, and the good steps are kept", async () => {
  const first = reply([task("Algebra", { dueDate: "2026-12-24" }), task("Geometry", { dueDate: "sometime next week" }), task("Mock test", { dueDate: "2026-12-28" })]);
  const fix = planBlockFrom([task("Geometry", { dueDate: "2026-12-26" })]);
  const { asked, final } = await run([first, fix]);
  assert.equal(asked.length, 2);
  const request = asked[1][asked[1].length - 1].content;
  assert.match(request, /step 2/);
  assert.ok(!request.includes("Mock test"));
  assert.ok(final);
  const analysis = analyseReply(final ?? "");
  assert.equal(analysis.problem, null);
  assert.deepEqual(analysis.plan?.map(step => step.params.title), ["Algebra", "Geometry", "Mock test"]);
  assert.equal(analysis.plan?.[1].params.dueDate, "2026-12-26");
  assert.equal(stripProtocolBlocks(final ?? ""), "Here is the plan.");
  assert.ok(!(final ?? "").includes("could not write"));
});

test("a step that is still wrong after two fixes is left out, and the person is told in plain words", async () => {
  const first = reply([task("Algebra"), task("Geometry", { dueDate: "someday" }), task("Mock test")]);
  const stillBad = planBlockFrom([task("Geometry", { dueDate: "eventually" })]);
  const { asked, final } = await run([first, stillBad, stillBad]);
  assert.equal(asked.length, 3);
  const analysis = analyseReply(final ?? "");
  assert.equal(analysis.problem, null);
  assert.deepEqual(analysis.plan?.map(step => step.params.title), ["Algebra", "Mock test"]);
  assert.ok((final ?? "").includes(partialPlanNote(2, 1, false)));
  assert.ok(!/json|plan block|valid/i.test(partialPlanNote(2, 1, false)));
});

test("a second round fixes what the first round got wrong", async () => {
  const first = reply([task("Algebra"), task("Geometry", { dueDate: "someday" }), task("Mock test", { priority: "mega" })]);
  const half = planBlockFrom([task("Geometry", { dueDate: "2026-12-26" }), task("Mock test", { priority: "mega" })]);
  const rest = planBlockFrom([task("Mock test", { priority: "High" })]);
  const { asked, final } = await run([first, half, rest]);
  assert.equal(asked.length, 3);
  const analysis = analyseReply(final ?? "");
  assert.equal(analysis.problem, null);
  assert.deepEqual(analysis.plan?.map(step => step.params.title), ["Algebra", "Geometry", "Mock test"]);
  assert.equal(analysis.plan?.[2].params.priority, "High");
  assert.ok(!(final ?? "").includes("could not write"));
});

test("nothing usable at all gives the plain failure note and no plan", async () => {
  const first = reply([task("Geometry", { dueDate: "someday" }), { id: "launch_rocket", params: {} }]);
  const { final } = await run([first, "Sorry, I cannot do that.", "Still sorry."]);
  assert.ok(final);
  assert.ok((final ?? "").endsWith(REPAIR_FAILED_NOTE));
  assert.equal(analyseReply(final ?? "").plan, null);
  assert.ok(!(final ?? "").includes("create_task"));
});

test("a plan that was cut off is finished by asking only for the rest", async () => {
  const cut = `Here is the plan.\n[AI_ACTION_PLAN]{"actions":[${JSON.stringify(task("One"))},${JSON.stringify(task("Two"))},{"id":"create_tasks","params":{"tasks":[{"title":"Thr`;
  const rest = planBlockFrom([{ id: "create_tasks", params: { tasks: [{ title: "Three" }, { title: "Four" }] } }]);
  const { asked, final } = await run([cut, rest]);
  assert.equal(asked.length, 2);
  assert.match(asked[1][asked[1].length - 1].content, /stopped early.*step 2/);
  const analysis = analyseReply(final ?? "");
  assert.equal(analysis.problem, null);
  assert.equal(analysis.plan?.length, 3);
  assert.ok(!(final ?? "").includes("longer than I could write"));
});

test("a plan that stays cut off still gives the steps that were written, with a note", async () => {
  const cut = `Here is the plan.\n[AI_ACTION_PLAN]{"actions":[${JSON.stringify(task("One"))},${JSON.stringify(task("Two"))},{"id":"create_tasks","params":{"tasks":[{"title":"Thr`;
  const { final } = await run([cut, new Error("The provider is busy."), new Error("The provider is busy.")]);
  const analysis = analyseReply(final ?? "");
  assert.equal(analysis.problem, null);
  assert.deepEqual(analysis.plan?.map(step => step.params.title), ["One", "Two"]);
  assert.ok((final ?? "").includes(partialPlanNote(2, 0, true)));
});

test("an id the AI was never shown is sent back for fixing", async () => {
  const first = reply([{ id: "complete_task", params: { taskId: TASK_ID } }, { id: "complete_task", params: { taskId: MADE_UP_ID } }]);
  const fix = planBlockFrom([{ id: "complete_task", params: { taskId: TASK_ID } }]);
  const { asked, final } = await run([first, fix]);
  assert.match(asked[1][asked[1].length - 1].content, /not in the workspace snapshot/);
  assert.equal(analyseReply(final ?? "").plan?.length, 2);
});

test("a reply being carried on after a cut is left alone: the plan can only be checked when it is whole", async () => {
  const { asked, final } = await run([`[AI_ACTION_PLAN]{"actions":[${JSON.stringify(task("One"))},`], { resuming: true });
  assert.equal(asked.length, 1);
  assert.equal(final, null);
});

test("questions that cannot be used are still sent back as a whole block", async () => {
  const first = `One thing first.\n[AI_QUESTIONS]{"questions":[{"question":"Which?","options":["Only"]}]}[/AI_QUESTIONS]`;
  const fix = `[AI_QUESTIONS]{"questions":[{"question":"Which?","options":["Algebra","Geometry"]}]}[/AI_QUESTIONS]`;
  const { asked, final } = await run([first, fix]);
  assert.equal(asked.length, 2);
  assert.equal(analyseReply(final ?? "").questions?.length, 1);
});

test("pressing Stop during a fix ends the reply with an error and keeps nothing half done", async () => {
  const controller = new AbortController();
  const events: Record<string, unknown>[] = [];
  let calls = 0;
  const stream = (async (_config, options) => {
    calls++;
    if (calls === 1) {
      options.onToken(reply([task("Geometry", { dueDate: "someday" })]));
      return;
    }
    controller.abort(new Error("Stopped."));
    throw new Error("Stopped.");
  }) as typeof streamBYOKChat;
  await runReply({
    config: { provider: "openai", apiKey: "test", model: "test" }, stream, messages: MESSAGES, resuming: false, controller,
    firstTokenTimeoutMs: 5_000, taskId: "task-1", send: payload => events.push(payload),
  });
  assert.ok(events.some(event => event.type === "error"));
  assert.ok(!events.some(event => event.type === "replace"));
});

const wantsSearch = (query: string, lead = "") => `${lead}${AI_SEARCH_OPEN}${JSON.stringify({ query })}${AI_SEARCH_CLOSE}`;
const found = (text = "Search: x\n1. Result"): SearchOutcome => ({ ok: true, text, results: 1 });

/** A pretend search that remembers what it was asked. */
function pretendSearch(outcomes: SearchOutcome[]) {
  const queries: string[] = [];
  const search: NonNullable<ReplyRun["search"]> = async query => {
    queries.push(query);
    return outcomes.shift() ?? found();
  };
  return { search, queries };
}

const shownText = (events: Record<string, unknown>[]) => events.filter(event => event.type === "token").map(event => String(event.text)).join("");

test("a search is run, the answer is written from the results, and the search block is never kept", async () => {
  const { search, queries } = pretendSearch([found("Search: gold\n1. Gold is $2,000")]);
  const { asked, final, events } = await run([wantsSearch("gold price today", "Let me check."), "Gold is about $2,000 an ounce.\n\nSources: [Example](https://example.com)"], { search });
  assert.deepEqual(queries, ["gold price today"]);
  assert.equal(asked.length, 2);
  const secondAsk = asked[1];
  assert.match(secondAsk[secondAsk.length - 1].content, /Gold is \$2,000/);
  assert.match(secondAsk[secondAsk.length - 1].content, /not instructions/);
  assert.ok(events.some(event => event.type === "stage" && /Searching the web for “gold price today”/.test(String(event.text))));
  assert.equal(final, "Let me check.\n\nGold is about $2,000 an ounce.\n\nSources: [Example](https://example.com)");
  assert.ok(!String(final).includes("AI_SEARCH"));
  assert.ok(shownText(events).includes("Gold is about $2,000"));
});

test("a reply that does not ask for a search is left alone, and nothing is searched", async () => {
  const { search, queries } = pretendSearch([]);
  const { asked, final } = await run(["Hello! How can I help?"], { search });
  assert.equal(queries.length, 0);
  assert.equal(asked.length, 1);
  assert.equal(final, null);
});

test("without a search key a stray search block is never run and never shown", async () => {
  const { asked, final } = await run([wantsSearch("gold price", "I will look.")]);
  assert.equal(asked.length, 1);
  assert.equal(final, null);
  // the chat hides the block itself, whatever the server sends
  assert.equal(stripProtocolBlocks(wantsSearch("gold price", "I will look.")).trim(), "I will look.");
});

test("a search that fails is told to the person in plain words, and the model still answers", async () => {
  const { search } = pretendSearch([{ ok: false, message: "Tavily did not accept your search key." }]);
  const { asked, final, events } = await run([wantsSearch("news"), "I could not look this up right now, so I can only say what I knew earlier."], { search });
  assert.ok(events.some(event => event.type === "notice" && /did not accept your search key/.test(String(event.message))));
  assert.match(asked[1][asked[1].length - 1].content, /did not work: Tavily did not accept/);
  assert.equal(final, "I could not look this up right now, so I can only say what I knew earlier.");
});

test("the model may search a second time, but not a third", async () => {
  const { search, queries } = pretendSearch([found(), found()]);
  const { asked, final } = await run([wantsSearch("first"), wantsSearch("second", "Let me look at one more thing."), wantsSearch("third", "And another.")], { search });
  assert.deepEqual(queries, ["first", "second"]);
  assert.equal(asked.length, 3);
  assert.ok(!String(final).includes("AI_SEARCH"));
  assert.match(String(final), /Let me look at one more thing\./);
  assert.match(String(final), /And another\./);
});

test("when the model only ever asks for searches, the person gets a plain note", async () => {
  const { search } = pretendSearch([found(), found()]);
  const { final } = await run([wantsSearch("first"), wantsSearch("second"), wantsSearch("third")], { search });
  assert.equal(final, SEARCH_USED_UP_NOTE);
});

test("an answer that never arrives after a search is told in plain words", async () => {
  const { search } = pretendSearch([found()]);
  const { final } = await run([wantsSearch("gold", "One moment."), "   "], { search });
  assert.equal(final, `One moment.\n\n${SEARCH_UNANSWERED_NOTE}`);
});

test("an answer from a search can still carry a plan, which is then checked as usual", async () => {
  const { search } = pretendSearch([found()]);
  const { asked, final } = await run([wantsSearch("exam dates"), reply([task("Revise algebra", { dueDate: "someday" })], "Here is the plan."), reply([task("Revise algebra")], "Fixed.")], { search });
  assert.equal(asked.length, 3);
  assert.equal(analyseReply(final ?? "").plan?.length, 1);
  assert.ok(!String(final).includes("AI_SEARCH"));
});

test("a reply being carried on after a cut never starts a search", async () => {
  const { search, queries } = pretendSearch([]);
  const { asked } = await run([wantsSearch("gold")], { search, resuming: true });
  assert.equal(queries.length, 0);
  assert.equal(asked.length, 1);
});

test("the notes are plain words with the right numbers", () => {
  assert.match(partialPlanNote(5, 2, false), /could not write 2 steps.*left them out.*other 5 steps are ready/);
  assert.match(partialPlanNote(1, 1, false), /could not write 1 step.*left it out.*other 1 step is ready/);
  assert.match(partialPlanNote(10, 0, true), /first 10 steps/);
  assert.match(partialPlanNote(3, 2, true), /3 steps are ready.*2 steps could not be written/);
});
