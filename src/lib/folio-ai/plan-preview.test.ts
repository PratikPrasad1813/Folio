import assert from "node:assert/strict";
import test from "node:test";
import { countPlan, describePlan, eventsToUndo, formatPlanDate, markRemoved, summarisePlan, wasRemoved, type PlanActionLike } from "./plan-preview";

const PLAN: PlanActionLike[] = [
  { id: "create_project", params: { ref: "p", name: "Orion", description: "A new app", priority: "High", dueDate: "2026-12-30" } },
  { id: "create_milestones", params: { projectId: "$p", milestones: [{ ref: "m1", title: "Research", dueDate: "2026-12-10" }, { ref: "m2", title: "Prototype", dueDate: "2026-12-20" }] } },
  { id: "create_tasks", params: { projectId: "$p", tasks: [
    { title: "Interview five users", milestoneId: "$m1", priority: "Urgent", dueDate: "2026-12-06", estimateMinutes: 90, subtasks: ["Write questions", "Book calls"] },
    { title: "Sketch the home screen", milestoneId: "$m2", priority: "Medium", labels: ["design"] },
  ] } },
];

test("a new project is described with its milestones and tasks inside it", () => {
  const steps = describePlan(PLAN);
  assert.deepEqual(steps.map(step => step.kind), ["project", "milestones", "tasks"]);
  assert.deepEqual(steps.map(step => step.nested), [false, true, true]);
  assert.equal(steps[0].lines[0].text, "Orion");
  assert.ok(steps[0].lines[0].chips.includes("High priority"));
  assert.equal(steps[1].lines.length, 2);
});

test("a task shows its milestone by name, its priority, date and estimate", () => {
  const task = describePlan(PLAN)[2].lines[0];
  assert.equal(task.text, "Interview five users");
  assert.ok(task.chips.includes("Urgent"));
  assert.ok(task.chips.includes("milestone: Research"));
  assert.ok(task.chips.includes("1.5 h"));
  assert.ok(task.chips.some(chip => chip.startsWith("due ")));
  assert.match(task.note ?? "", /2 sub-tasks: Write questions · Book calls/);
});

test("changes to existing items use the item's name, not its id", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const steps = describePlan([{ id: "update_task", params: { taskId: id, priority: "Urgent", dueDate: "2026-12-05" } }], new Map([[id, "Finish chapter 3"]]));
  assert.equal(steps[0].heading, "Update task");
  assert.equal(steps[0].lines[0].text, "Finish chapter 3");
  assert.ok(steps[0].lines[0].chips.includes("Priority: Urgent"));
});

test("an id that is not in the workspace is described in plain words", () => {
  const steps = describePlan([{ id: "delete_task", params: { taskId: "22222222-2222-4222-8222-222222222222" } }]);
  assert.equal(steps[0].destructive, true);
  assert.match(steps[0].lines[0].text, /no longer in your workspace/);
});

test("counts and the one-line summary", () => {
  const counts = countPlan(PLAN);
  assert.deepEqual(counts, { projects: 1, milestones: 2, tasks: 2, subtasks: 2, events: 0, other: 0 });
  assert.equal(summarisePlan(PLAN), "1 project · 2 milestones · 2 tasks · 2 sub-tasks");
});

test("dates read naturally and odd values are left as written", () => {
  assert.equal(formatPlanDate("2026-12-10"), "Thu 10 Dec");
  assert.equal(formatPlanDate("next week"), "next week");
});

test("a planned day lists its events together, with their times", () => {
  const day: PlanActionLike[] = [
    { id: "create_calendar_event", params: { title: "Study", start: "2026-12-24T09:00", end: "2026-12-24T10:00", allDay: false } },
    { id: "create_calendar_event", params: { title: "Walk", location: "Park", start: "2026-12-24T17:00", end: "2026-12-24T17:30", allDay: false } },
  ];
  const steps = describePlan(day, new Map(), "Asia/Kolkata");
  assert.equal(steps.length, 1);
  assert.equal(steps[0].heading, "Google Calendar events (2)");
  assert.deepEqual(steps[0].lines.map(line => line.text), ["Study", "Walk"]);
  assert.deepEqual(steps[0].lines[1].chips, ["24 Dec, 17:00 – 17:30", "Park"]);
  assert.equal(summarisePlan(day), "2 calendar events");
});

test("a calendar event to delete is named when its title is known", () => {
  const actions = [{ id: "delete_calendar_event", params: { eventId: "abc123def" } }];
  const named = describePlan(actions, new Map([["abc123def", "Study (24 Dec, 09:00 – 10:00)"]]));
  assert.equal(named[0].destructive, true);
  assert.equal(named[0].lines[0].text, "Study (24 Dec, 09:00 – 10:00)");
  assert.equal(describePlan(actions)[0].lines[0].text, "An event in your Google Calendar");
});

test("undo takes only the events the plan added, and only once", () => {
  const results = [
    { actionId: "create_task", ok: true, summary: "task", result: { id: "t" } },
    { actionId: "create_calendar_event", ok: true, summary: "one", result: { id: "a" } },
    { actionId: "create_calendar_event", ok: false, summary: "failed" },
    { actionId: "update_calendar_event", ok: true, summary: "changed", result: { id: "c" } },
    { actionId: "create_calendar_event", ok: true, summary: "two", result: { id: "b" } },
  ];
  assert.deepEqual(eventsToUndo(results), [{ index: 1, id: "a" }, { index: 4, id: "b" }]);
  const after = markRemoved(results, [1]);
  assert.equal(wasRemoved(after[1]), true);
  assert.equal(wasRemoved(after[4]), false);
  assert.deepEqual(eventsToUndo(after), [{ index: 4, id: "b" }]);
  assert.deepEqual(eventsToUndo(undefined), []);
});
