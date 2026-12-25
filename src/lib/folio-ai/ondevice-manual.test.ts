import assert from "node:assert/strict";
import test from "node:test";
import { validateActionPlan } from "./actions";
import { analyseReply } from "./intent-pipeline";
import { estimateTokenCount } from "./config";
import { ACTIONS_FOR, actionsFor, buildOnDeviceManual, classifyRequest, examples, ID_PLACEHOLDER, ONDEVICE_LIMITS, renderExample } from "./ondevice-manual";

const TODAY = "2026-12-20";
const REAL_ID = "3f2c8a9e-1b4d-4c7e-9a5f-0d6e7b8c9a10";

test("every worked example is a plan Folio's own checker accepts", () => {
  for (const example of examples(TODAY)) {
    if (!example.actions) continue;
    const real = example.actions.map(action => JSON.parse(JSON.stringify(action).split(ID_PLACEHOLDER).join(REAL_ID)));
    const checked = validateActionPlan(real);
    assert.ok(Array.isArray(checked), `${example.topic}: ${JSON.stringify(checked)}`);
  }
});

test("each example, as the model reads it, is read back as a good plan by the reply checker", () => {
  const known = new Set([REAL_ID]);
  for (const example of examples(TODAY)) {
    const text = renderExample(example).split(ID_PLACEHOLDER).join(REAL_ID);
    const reply = text.slice(text.indexOf("You: ") + 5);
    const analysis = analyseReply(reply, { knownIds: known });
    if (example.actions) {
      assert.equal(analysis.problem, null, `${example.topic}: ${analysis.problem}`);
      assert.equal(analysis.plan?.length, example.actions.length, example.topic);
    } else {
      assert.equal(analysis.plan, null, example.topic);
    }
  }
});

test("the examples never contain a real-looking id the model could copy", () => {
  for (const example of examples(TODAY)) {
    assert.doesNotMatch(renderExample(example), /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i, example.topic);
  }
});

test("example dates are counted from today", () => {
  const plan = examples(TODAY).find(example => example.topic === "task");
  assert.equal(plan?.actions?.[0].params.dueDate, "2026-12-21");
  const later = examples("2027-01-30").find(example => example.topic === "plan");
  assert.equal(((later?.actions?.[0].params) as { dueDate: string }).dueDate, "2027-02-20");
});

test("requests are told apart by plain word rules", () => {
  const cases: [string, string][] = [
    ["Add a task to buy milk", "task"],
    ["Help me plan a project to launch my shop", "plan"],
    ["Mark the report as done", "update"],
    ["Delete the old brochure task", "delete"],
    ["Put a meeting on my calendar tomorrow at 3", "calendar"],
    ["Plan my day", "calendar"],
    ["Remind me to pay rent", "reminder"],
    ["I have an idea for a newsletter", "ideas"],
    ["What's overdue?", "report"],
    ["Give me a summary of my projects", "report"],
  ];
  for (const [text, topic] of cases) assert.ok(classifyRequest(text).includes(topic as never), `${text} → ${classifyRequest(text).join(",")}`);
  assert.deepEqual(classifyRequest("Hello there"), ["chat"]);
  assert.deepEqual(classifyRequest("Tell me a joke about cats"), ["chat"]);
});

test("only the actions a request may need are described", () => {
  const manual = buildOnDeviceManual({ model: "folio-ai-lite", request: "Add a task to call mum", today: TODAY });
  assert.match(manual, /- create_task/);
  assert.doesNotMatch(manual, /- delete_project/);
  assert.doesNotMatch(manual, /calendar_event/);
  assert.ok(actionsFor(["calendar"], 14, "write").includes("create_calendar_event"));
  assert.ok(!actionsFor(["calendar"], 14, "off").some(id => id.includes("calendar_event")), "calendar actions are hidden when calendar is off");
  const reading = actionsFor(["calendar"], 14, "read");
  assert.ok(reading.includes("list_calendar_events") && !reading.includes("create_calendar_event"), "read access lists events and changes none");
});

test("every action named in the rules exists", async () => {
  const { FOLIO_AI_ACTIONS } = await import("./actions");
  const real = new Set(FOLIO_AI_ACTIONS.map(action => action.id));
  for (const [topic, ids] of Object.entries(ACTIONS_FOR)) for (const id of ids) assert.ok(real.has(id), `${topic}: ${id} is not an action`);
});

test("the manual stays small enough for the model's memory", () => {
  const requests = ["Hello", "Add a task to call mum", "Help me plan a project to launch my shop in three weeks", "Mark the report done and move the invoice", "Put a meeting on my calendar tomorrow", "What's overdue this week?", "Delete the old brochure task", "Remind me about rent", "I have an idea"];
  for (const model of ["folio-ai", "folio-ai-lite"] as const) {
    const limits = ONDEVICE_LIMITS[model];
    for (const request of requests) {
      const tokens = estimateTokenCount(buildOnDeviceManual({ model, request, today: TODAY, calendar: "write" }));
      // The manual may use about a third of the context; the snapshot, the chat and the reply need the rest.
      assert.ok(tokens < limits.contextTokens / 3, `${model} / ${request}: ${tokens} tokens`);
    }
  }
});

test("the off-topic rule is gentle, and the assistant's own name and style are used", () => {
  const manual = buildOnDeviceManual({ model: "folio-ai", request: "Tell me a joke", today: TODAY, prefs: { assistantName: "Iris", style: "concise" } });
  assert.match(manual, /You are Iris/);
  assert.match(manual, /Your style is concise/);
  assert.match(manual, /Never refuse rudely/);
  assert.match(manual, /joke about cats/);
});

test("Folio AI may ask questions; the smaller Lite is not asked to", () => {
  assert.match(buildOnDeviceManual({ model: "folio-ai", request: "Plan my trip", today: TODAY }), /\[AI_QUESTIONS\]/);
  assert.doesNotMatch(buildOnDeviceManual({ model: "folio-ai-lite", request: "Plan my trip", today: TODAY }), /\[AI_QUESTIONS\]/);
});
