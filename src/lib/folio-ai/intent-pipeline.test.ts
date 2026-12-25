import assert from "node:assert/strict";
import test from "node:test";
import {
  analyseReply,
  blockFromRepair,
  extractActionPlan,
  extractQuestions,
  idsInText,
  mergeRepairedSteps,
  parseModelJson,
  planBlockFrom,
  repairAndExtractActionPlan,
  repairJson,
  repairRequest,
  repairStepsRequest,
  spliceRepair,
  stripProtocolBlocks,
} from "./intent-pipeline";

const PLAN = {
  actions: [
    { id: "create_project", params: { ref: "p", name: "Maths Test Prep", priority: "High" } },
    { id: "create_tasks", params: { projectId: "$p", tasks: [{ title: "Revise AP and GP" }, { title: "Surface area" }] } },
  ],
};

const QUESTIONS = { questions: [{ id: "time", question: "How many days do you have?", options: ["One day", "Three days", "A week"] }] };

test("reads a plan inside the [AI_ACTION_PLAN] tags", () => {
  const reply = `Good luck!\n\n[AI_ACTION_PLAN]\n${JSON.stringify(PLAN)}\n[/AI_ACTION_PLAN]`;
  const actions = extractActionPlan(reply);
  assert.equal(actions?.length, 2);
  assert.equal(actions?.[0].id, "create_project");
});

test("reads a plan the model wrapped in a ```json fence (what Gemini often does)", () => {
  const reply = `Here is a plan.\n\n\`\`\`json\n${JSON.stringify(PLAN)}\n\`\`\``;
  assert.equal(extractActionPlan(reply)?.length, 2);
});

test("reads a bare {\"actions\": …} object with no tags", () => {
  assert.equal(extractActionPlan(`Sure.\n${JSON.stringify(PLAN)}`)?.length, 2);
});

test("a normal answer has no plan, and odd input never throws", () => {
  assert.equal(extractActionPlan("An arithmetic progression adds the same number each time."), null);
  assert.equal(extractActionPlan(""), null);
  assert.equal(extractActionPlan("[AI_ACTION_PLAN]{not json"), null);
  assert.equal(repairAndExtractActionPlan(undefined as unknown as string), null);
  assert.deepEqual(analyseReply("Just talking."), { plan: null, questions: null, problem: null });
});

test("apostrophes inside text no longer break a plan", () => {
  const plan = { actions: [{ id: "create_task", params: { title: "Revise Euclid's lemma", description: "Don't skip the 'converse' part" } }] };
  const reply = `[AI_ACTION_PLAN]${JSON.stringify(plan)}[/AI_ACTION_PLAN]`;
  const actions = extractActionPlan(reply);
  assert.equal(actions?.[0].params.title, "Revise Euclid's lemma");
  assert.equal(actions?.[0].params.description, "Don't skip the 'converse' part");
});

test("the usual JSON slips are repaired: comments, trailing commas, single quotes, raw line breaks", () => {
  const sloppy = `[AI_ACTION_PLAN]{
    // a comment
    actions: [
      {'id': 'create_task', 'params': {'title': 'Read chapter 2', 'description': 'Line one
line two', priority: 'High',},},
    ],
  }[/AI_ACTION_PLAN]`;
  const actions = extractActionPlan(sloppy);
  assert.equal(actions?.length, 1);
  assert.equal(actions?.[0].params.priority, "High");
  assert.equal(actions?.[0].params.title, "Read chapter 2");
  assert.match(String(actions?.[0].params.description), /Line one\nline two/);
  assert.deepEqual(parseModelJson("{'a': True, 'b': None}"), { a: true, b: null });
  assert.equal(JSON.parse(repairJson("{'a': 'it\\'s'}")).a, "it's");
});

test("names a model might use for an action are mapped to the real one", () => {
  const reply = `[AI_ACTION_PLAN]{"actions":[{"id":"add-task","params":{"title":"Read chapter 2"}}]}[/AI_ACTION_PLAN]`;
  assert.equal(extractActionPlan(reply)?.[0].id, "create_task");
});

test("a plan that is cut off is reported as a problem the model can fix, not silently dropped", () => {
  const cut = `Here is the plan.\n[AI_ACTION_PLAN]{"actions":[{"id":"create_tasks","params":{"tasks":[{"title":"One"},{"title":"Tw`;
  const analysis = analyseReply(cut);
  assert.equal(analysis.plan, null);
  assert.match(analysis.problem ?? "", /not valid JSON|cut off/i);
});

test("a made-up id is reported as a problem", () => {
  const reply = `[AI_ACTION_PLAN]{"actions":[{"id":"complete_task","params":{"taskId":"task-1"}}]}[/AI_ACTION_PLAN]`;
  const analysis = analyseReply(reply);
  assert.equal(analysis.plan, null);
  assert.match(analysis.problem ?? "", /snapshot|id/i);
});

test("an action Folio does not have is reported as a problem", () => {
  const reply = `[AI_ACTION_PLAN]{"actions":[{"id":"launch_rocket","params":{}}]}[/AI_ACTION_PLAN]`;
  assert.match(analyseReply(reply).problem ?? "", /not one of Folio AI/);
});

test("long text is shortened instead of throwing the whole plan away", () => {
  const long = "x".repeat(900);
  const reply = `[AI_ACTION_PLAN]{"actions":[{"id":"create_task","params":{"title":"${long}","description":"${"y".repeat(9000)}"}}]}[/AI_ACTION_PLAN]`;
  const actions = extractActionPlan(reply);
  assert.ok(actions);
  assert.ok(String(actions?.[0].params.title).length <= 200);
});

test("questions are read with their options", () => {
  const reply = `I need one thing first.\n[AI_QUESTIONS]${JSON.stringify(QUESTIONS)}[/AI_QUESTIONS]`;
  const questions = extractQuestions(reply);
  assert.equal(questions?.length, 1);
  assert.deepEqual(questions?.[0].options, ["One day", "Three days", "A week"]);
  assert.equal(questions?.[0].multiple, false);
  assert.equal(analyseReply(reply).plan, null);
});

test("questions win over a plan in the same reply: the answers have to come first", () => {
  const reply = `[AI_QUESTIONS]${JSON.stringify(QUESTIONS)}[/AI_QUESTIONS]\n[AI_ACTION_PLAN]${JSON.stringify(PLAN)}[/AI_ACTION_PLAN]`;
  const analysis = analyseReply(reply);
  assert.ok(analysis.questions);
  assert.equal(analysis.plan, null);
});

test("a question with one option, or too many questions, is a problem", () => {
  const one = `[AI_QUESTIONS]{"questions":[{"question":"Which?","options":["Only"]}]}[/AI_QUESTIONS]`;
  assert.match(analyseReply(one).problem ?? "", /at least 2/);
  const many = { questions: Array.from({ length: 6 }, (_, index) => ({ question: `Question ${index}?`, options: ["a", "b"] })) };
  assert.match(analyseReply(`[AI_QUESTIONS]${JSON.stringify(many)}[/AI_QUESTIONS]`).problem ?? "", /at most 4/);
});

test("the person never sees the blocks", () => {
  const withPlan = `Here is what I will do.\n\n[AI_ACTION_PLAN]${JSON.stringify(PLAN)}[/AI_ACTION_PLAN]`;
  assert.equal(stripProtocolBlocks(withPlan), "Here is what I will do.");
  const withQuestions = `One question.\n[AI_QUESTIONS]${JSON.stringify(QUESTIONS)}[/AI_QUESTIONS]`;
  assert.equal(stripProtocolBlocks(withQuestions), "One question.");
  // still being written
  assert.equal(stripProtocolBlocks('Working on it.\n[AI_ACTION_PLAN]{"actions":[{"id":"create_'), "Working on it.");
  // a plan the model wrote without tags, inside a fence that holds a bare object
  const fenced = `Plan:\n\`\`\`json\n${JSON.stringify(PLAN)}\n\`\`\`\nDone.`;
  const stripped = stripProtocolBlocks(fenced);
  assert.ok(!stripped.includes("create_project"));
  assert.match(stripped, /Plan:/);
  assert.match(stripped, /Done\./);
});

test("asking the model to fix a block, and putting the fixed block back", () => {
  const request = repairRequest("The action plan is not valid JSON.");
  assert.match(request, /not valid JSON/);
  assert.match(request, /\[AI_ACTION_PLAN\]/);
  const original = `I will set it up.\n[AI_ACTION_PLAN]{"actions":[{"id":"create_t`;
  const fixedReply = `[AI_ACTION_PLAN]${JSON.stringify(PLAN)}[/AI_ACTION_PLAN]`;
  const block = blockFromRepair(fixedReply);
  assert.ok(block);
  const merged = spliceRepair(original, block ?? "");
  assert.ok(merged.startsWith("I will set it up."));
  assert.equal(extractActionPlan(merged)?.length, 2);
  assert.equal(analyseReply(merged).problem, null);
  assert.equal(blockFromRepair("Sorry, I cannot do that."), null);
});

test("a repair reply that only has a fenced plan is still accepted", () => {
  const block = blockFromRepair(`\`\`\`json\n${JSON.stringify(PLAN)}\n\`\`\``);
  assert.ok(block);
  assert.equal(extractActionPlan(block ?? "")?.length, 2);
});

test("plan-local references to earlier steps are accepted", () => {
  const reply = `[AI_ACTION_PLAN]${JSON.stringify({ actions: [
    { id: "create_project", params: { ref: "orion", name: "Orion" } },
    { id: "create_milestones", params: { projectId: "$orion", milestones: [{ ref: "m1", title: "Research" }] } },
    { id: "create_tasks", params: { projectId: "$orion", tasks: [{ title: "Interview users", milestoneId: "$m1", subtasks: ["Write questions"] }] } },
  ] })}[/AI_ACTION_PLAN]`;
  const actions = extractActionPlan(reply);
  assert.equal(actions?.length, 3);
  const tasks = actions?.[2].params.tasks as { milestoneId: string; subtasks: string[] }[];
  assert.equal(tasks[0].milestoneId, "$m1");
  assert.deepEqual(tasks[0].subtasks, ["Write questions"]);
});

/* ------------------------------------------------------------------ */
/* A plan with one bad step is mended, not thrown away                 */
/* ------------------------------------------------------------------ */

const TASK_ID = "3f2a1b4c-5d6e-4f70-8a9b-0c1d2e3f4a5b";
const OTHER_ID = "9a8b7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d";
const block = (steps: unknown[]) => `Here is the plan.\n[AI_ACTION_PLAN]${JSON.stringify({ actions: steps })}[/AI_ACTION_PLAN]`;

test("one bad step does not cost the whole plan: the good steps are kept and the bad one is named", () => {
  const analysis = analyseReply(block([
    { id: "create_task", params: { title: "Revise algebra", dueDate: "2026-12-24" } },
    { id: "create_task", params: { title: "Revise geometry", dueDate: "sometime next week" } },
    { id: "create_task", params: { title: "Mock test", dueDate: "2026-12-28" } },
  ]));
  assert.equal(analysis.plan, null);
  assert.match(analysis.problem ?? "", /Action 2 \(create_task\).*real date/);
  const steps = analysis.reading?.steps ?? [];
  assert.deepEqual(steps.map(step => step.action !== null), [true, false, true]);
  assert.equal(analysis.reading?.cutOff, false);
  assert.equal(steps[1].position, 1);
  assert.deepEqual(steps[1].raw, { id: "create_task", params: { title: "Revise geometry", dueDate: "sometime next week" } });
});

test("a plan with no problems has no reading, and plain replies stay exactly as before", () => {
  const analysis = analyseReply(block([{ id: "create_task", params: { title: "Revise algebra" } }]));
  assert.equal(analysis.problem, null);
  assert.equal(analysis.plan?.length, 1);
  assert.equal("reading" in analysis, false);
  assert.deepEqual(analyseReply("Just talking."), { plan: null, questions: null, problem: null });
});

test("a plan that was cut off keeps every step that was finished", () => {
  const cut = `Plan:\n[AI_ACTION_PLAN]{"actions":[{"id":"create_task","params":{"title":"One"}},{"id":"create_task","params":{"title":"Two"}},{"id":"create_tasks","params":{"tasks":[{"title":"Thr`;
  const analysis = analyseReply(cut);
  assert.equal(analysis.plan, null);
  assert.match(analysis.problem ?? "", /not valid JSON|cut off/i);
  assert.equal(analysis.reading?.cutOff, true);
  assert.deepEqual(analysis.reading?.steps.map(step => step.action?.id), ["create_task", "create_task"]);
});

test("an id written inside a label is accepted, and so are other shapes of a step", () => {
  const analysis = analyseReply(block([
    { id: "complete_task", params: { taskId: `[${TASK_ID}] Revise algebra` } },
    { action: "create_task", title: "Flat step", due_date: "2026-12-24", estimate_minutes: "45 min" },
    { type: "add-task", arguments: JSON.stringify({ title: "Arguments as text" }) },
    { id: "create_task", parameters: { name: "Named like a project" } },
  ]));
  assert.equal(analysis.problem, null);
  const plan = analysis.plan ?? [];
  assert.equal(plan[0].params.taskId, TASK_ID);
  assert.equal(plan[1].params.dueDate, "2026-12-24");
  assert.equal(plan[1].params.estimateMinutes, 45);
  assert.equal(plan[2].params.title, "Arguments as text");
  assert.equal(plan[3].params.title, "Named like a project");
});

test("steps that need a step that failed are set aside with it", () => {
  const analysis = analyseReply(block([
    { id: "create_project", params: { ref: "p", name: "Exam prep", dueDate: "the day before" } },
    { id: "create_milestones", params: { projectId: "$p", milestones: [{ ref: "m1", title: "Basics" }] } },
    { id: "create_tasks", params: { projectId: "$p", tasks: [{ title: "Read chapter 1", milestoneId: "$m1" }] } },
    { id: "create_task", params: { title: "Buy a calculator" } },
    { id: "create_task", params: { title: "Revise", projectId: "$last_project" } },
  ]));
  const steps = analysis.reading?.steps ?? [];
  assert.deepEqual(steps.map(step => step.action !== null), [false, false, false, true, false]);
  assert.match(steps[1].reason ?? "", /“\$p”.*could not be used/);
  assert.match(steps[2].reason ?? "", /could not be used/);
  assert.match(steps[4].reason ?? "", /creates a project could not be used/);
});

test("steps that point at an earlier step by number are set aside when the numbering would change", () => {
  const analysis = analyseReply(block([
    { id: "create_project", params: { name: "Bad", dueDate: "never" } },
    { id: "create_project", params: { name: "Good" } },
    { id: "create_task", params: { title: "Task", projectId: "$prev" } },
  ]));
  assert.deepEqual(analysis.reading?.steps.map(step => step.action !== null), [false, true, false]);
  assert.match(analysis.reading?.steps[2].reason ?? "", /numbering changed/);
  // with nothing left out, $prev is fine
  assert.equal(analyseReply(block([{ id: "create_project", params: { name: "Good" } }, { id: "create_task", params: { title: "Task", projectId: "$prev" } }])).problem, null);
});

test("an id the model was never shown is treated as made up, when the shown ids are known", () => {
  const reply = block([
    { id: "complete_task", params: { taskId: TASK_ID } },
    { id: "complete_task", params: { taskId: OTHER_ID } },
    { id: "create_task", params: { title: "New", projectId: "$p" } },
  ]);
  // without a list of shown ids nothing is flagged for being unknown
  assert.equal(analyseReply(reply).problem, null);
  const known = idsInText([`- [${TASK_ID.toUpperCase()}] Revise algebra`, "no ids here"]);
  assert.equal(known.has(TASK_ID), true);
  const analysis = analyseReply(reply, { knownIds: known });
  assert.deepEqual(analysis.reading?.steps.map(step => step.action !== null), [true, false, true]);
  assert.match(analysis.reading?.steps[1].reason ?? "", /9a8b7c6d….*not in the workspace snapshot/);
});

test("the follow-up message names only the steps to fix, with what was wrong and what was written", () => {
  const analysis = analyseReply(block([
    { id: "create_task", params: { title: "Fine" } },
    { id: "create_task", params: { title: "Broken", priority: "super-duper" } },
  ]));
  const request = repairStepsRequest(analysis.reading ?? { steps: [], cutOff: false });
  assert.match(request, /One step could not be used/);
  assert.match(request, /step 2: “priority” has an invalid value/);
  assert.match(request, /You wrote: .*Broken/);
  assert.ok(!request.includes("Fine"));
  assert.match(request, /Do not repeat the steps that were fine/);
  const cutRequest = repairStepsRequest({ steps: analysis.reading?.steps.slice(0, 1) ?? [], cutOff: true });
  assert.match(cutRequest, /stopped early.*step 1/);
  assert.match(cutRequest, /Send only the steps that were still missing/);
});

test("the second attempt takes the place of the broken steps and leaves the good ones alone", () => {
  const first = [
    { id: "create_task", params: { title: "A" } },
    { id: "create_task", params: { title: "B", dueDate: "someday" } },
    { id: "create_task", params: { title: "C" } },
    { id: "create_task", params: { title: "D", dueDate: "later" } },
  ];
  const reading = analyseReply(block(first)).reading;
  assert.ok(reading);
  const fixes = [{ id: "create_task", params: { title: "B", dueDate: "2026-12-24" } }, { id: "create_task", params: { title: "D", dueDate: "2026-12-26" } }];
  const merged = mergeRepairedSteps(reading, `[AI_ACTION_PLAN]${JSON.stringify({ actions: fixes })}[/AI_ACTION_PLAN]`);
  assert.deepEqual(merged?.items, [first[0], fixes[0], first[2], fixes[1]]);
  assert.equal(merged?.cutOff, false);
  const after = analyseReply(planBlockFrom(merged?.items ?? []));
  assert.equal(after.problem, null);
  assert.equal(after.plan?.length, 4);
});

test("when fewer steps come back than were asked for, they are matched by what they are", () => {
  const first = [
    { id: "create_task", params: { title: "A", dueDate: "someday" } },
    { id: "create_task", params: { title: "B" } },
    { id: "create_task", params: { title: "C", dueDate: "later" } },
  ];
  const reading = analyseReply(block(first)).reading;
  assert.ok(reading);
  const fixC = { id: "create_task", params: { title: "C", dueDate: "2026-12-26" } };
  const merged = mergeRepairedSteps(reading, planBlockFrom([fixC]));
  assert.deepEqual(merged?.items, [first[0], first[1], fixC]);
});

test("a whole plan sent again replaces the plan, a continuation is added to it, and an empty reply changes nothing", () => {
  const first = [
    { id: "create_task", params: { title: "A" } },
    { id: "create_task", params: { title: "B", dueDate: "someday" } },
  ];
  const reading = analyseReply(block(first)).reading;
  assert.ok(reading);
  const whole = [{ id: "create_task", params: { title: "A" } }, { id: "create_task", params: { title: "B", dueDate: "2026-12-24" } }, { id: "create_task", params: { title: "C" } }];
  assert.deepEqual(mergeRepairedSteps(reading, planBlockFrom(whole))?.items, whole);
  assert.equal(mergeRepairedSteps(reading, "Sorry, I cannot do that."), null);
  // only the unfinished end of a cut-off plan comes back
  const cut = analyseReply(`[AI_ACTION_PLAN]{"actions":[{"id":"create_task","params":{"title":"One"}},{"id":"create_tasks","params":{"tasks":[{"title":"Tw`).reading;
  assert.ok(cut);
  const rest = [{ id: "create_tasks", params: { tasks: [{ title: "Two" }, { title: "Three" }] } }];
  const merged = mergeRepairedSteps(cut, planBlockFrom(rest));
  assert.deepEqual(merged?.items, [{ id: "create_task", params: { title: "One" } }, ...rest]);
  assert.equal(merged?.cutOff, false);
});

test("a plan longer than one plan can hold keeps its first steps and counts as unfinished", () => {
  const many = Array.from({ length: 65 }, (_, index) => ({ id: "create_task", params: { title: `Task ${index + 1}` } }));
  const analysis = analyseReply(block(many));
  assert.equal(analysis.plan, null);
  assert.equal(analysis.reading?.steps.length, 60);
  assert.equal(analysis.reading?.cutOff, true);
});
