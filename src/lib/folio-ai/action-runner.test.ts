import test from "node:test";
import assert from "node:assert/strict";
import { ActionExecutionError, plural, runActionPlan, type ActionBackend, type WorkspaceMethod } from "@/lib/folio-ai/action-runner";

/**
 * A small fake workspace: it hands out ids and keeps what was made, so the tests can look at the
 * order of changes and at which ids a later step was given.
 */
function fakeBackend(options: { failOn?: (method: WorkspaceMethod, body: Record<string, unknown>) => string | null } = {}) {
  let counter = 0;
  const calls: { method: WorkspaceMethod; body: Record<string, unknown> }[] = [];
  const newId = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`;
  const backend: ActionBackend = {
    async mutate(method, body) {
      calls.push({ method, body });
      const refusal = options.failOn?.(method, body);
      if (refusal) return { status: 400, body: { error: refusal } };
      const data = (body.data ?? {}) as Record<string, unknown>;
      const id = typeof body.id === "string" ? body.id : newId();
      if (method === "POST" && body.kind === "tasks") return { status: 201, body: { item: { id, ...data }, subtasks: data.subtasks ?? [] } };
      return { status: method === "POST" ? 201 : 200, body: { item: { id, ...data } } };
    },
    async loadWorkspace() {
      return { projects: [{ id: "p1", name: "Garden", archived: false, status: "Active" }], tasks: [{ id: "t1", projectId: "p1", completed: false, status: "todo", priority: "High", dueDate: "2000-01-01" }], timezone: "UTC" };
    },
    async search(query) {
      return { groups: [{ label: "Tasks", items: [{ title: `${query} one` }, { title: `${query} two` }, { title: `${query} three` }] }] };
    },
    explain: error => (error instanceof Error && error.message === "known" ? "A friendly sentence." : null),
  };
  return { backend, calls };
}

test("plural words get the right ending", () => {
  assert.equal(plural(1, "match"), "1 match");
  assert.equal(plural(3, "match"), "3 matches");
  assert.equal(plural(2, "task"), "2 tasks");
  assert.equal(plural(0, "sub-task"), "0 sub-tasks");
  assert.equal(plural(2, "box"), "2 boxes");
  assert.equal(plural(2, "wish"), "2 wishes");
});

test("a later step can point at what an earlier step created", async () => {
  const { backend, calls } = fakeBackend();
  const results = await runActionPlan(backend, [
    { id: "create_project", params: { name: "Garden", ref: "garden" } },
    { id: "create_milestone", params: { projectId: "$garden", title: "Plant", ref: "plant" } },
    { id: "create_task", params: { title: "Buy seeds", projectId: "$garden", milestoneId: "$plant" } },
  ]);
  assert.deepEqual(results.map(result => result.ok), [true, true, true]);
  const project = calls[0];
  const task = calls[2].body.data as Record<string, unknown>;
  assert.equal(task.projectId, `00000000-0000-4000-8000-000000000001`);
  assert.equal(task.milestoneId, `00000000-0000-4000-8000-000000000002`);
  assert.equal(project.method, "POST");
});

test("a step that fails does not stop the others, and what needed it says why it was skipped", async () => {
  const { backend } = fakeBackend({ failOn: (_method, body) => (body.kind === "projects" ? "That name is already taken." : null) });
  const results = await runActionPlan(backend, [
    { id: "create_project", params: { name: "Garden", ref: "garden" } },
    { id: "create_milestone", params: { projectId: "$garden", title: "Plant" } },
    { id: "create_idea", params: { title: "Bees" } },
  ]);
  assert.deepEqual(results.map(result => result.ok), [false, false, true]);
  assert.equal(results[0].summary, "That name is already taken.");
  assert.match(results[1].summary, /the step that creates it did not finish/);
});

test("a reference that points at nothing is explained, not guessed", async () => {
  const { backend, calls } = fakeBackend();
  const [result] = await runActionPlan(backend, [{ id: "create_task", params: { title: "Water", projectId: "$nowhere" } }]);
  assert.equal(result.ok, false);
  assert.match(result.summary, /does not point at anything/);
  assert.equal(calls.length, 0);
});

test("a reference to the wrong kind of thing is refused", async () => {
  const { backend } = fakeBackend();
  const results = await runActionPlan(backend, [
    { id: "create_idea", params: { title: "Bees", ref: "bees" } },
    { id: "create_task", params: { title: "Water", projectId: "$bees" } },
  ]);
  assert.equal(results[1].ok, false);
  assert.equal(results[1].summary, "Skipped: “$bees” is an idea, but a project is needed here.");
});

test("tasks made in bulk go into the project the plan just created", async () => {
  const { backend, calls } = fakeBackend();
  const results = await runActionPlan(backend, [
    { id: "create_project", params: { name: "Garden" } },
    { id: "create_tasks", params: { tasks: [{ title: "Dig" }, { title: "Sow" }] } },
  ]);
  assert.equal(results[1].ok, true);
  assert.equal(results[1].summary, "Created 2 tasks in “Garden”.");
  const made = calls.filter(call => call.body.kind === "tasks").map(call => (call.body.data as Record<string, unknown>).projectId);
  assert.deepEqual(made, ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000001"]);
});

test("bulk creation keeps the tasks that worked and names the ones that did not", async () => {
  const { backend } = fakeBackend({ failOn: (_method, body) => ((body.data as Record<string, unknown> | undefined)?.title === "Bad" ? "Titles cannot be “Bad”." : null) });
  const [result] = await runActionPlan(backend, [{ id: "create_tasks", params: { tasks: [{ title: "Good" }, { title: "Bad" }] } }]);
  assert.equal(result.ok, true);
  assert.match(result.summary, /Created 1 of 2 tasks/);
  assert.match(result.summary, /“Bad”/);
});

test("when every bulk task fails the step fails", async () => {
  const { backend } = fakeBackend({ failOn: () => "Nope." });
  const [result] = await runActionPlan(backend, [{ id: "create_tasks", params: { tasks: [{ title: "A" }] } }]);
  assert.equal(result.ok, false);
  assert.match(result.summary, /^No tasks were created\./);
});

test("searching words its summary correctly", async () => {
  const { backend } = fakeBackend();
  const [result] = await runActionPlan(backend, [{ id: "search_workspace", params: { query: "seed" } }]);
  assert.equal(result.ok, true);
  assert.equal(result.summary, "Found 3 matches: “seed one”, “seed two”, “seed three”.");
});

test("a lookup with no hits says so", async () => {
  const { backend } = fakeBackend();
  backend.search = async () => ({ groups: [] });
  const [result] = await runActionPlan(backend, [{ id: "search_workspace", params: { query: "zebra" } }]);
  assert.equal(result.summary, "Nothing matched “zebra”.");
});

test("the workspace summary counts overdue work in the person's own day", async () => {
  const { backend } = fakeBackend();
  const [result] = await runActionPlan(backend, [{ id: "workspace_summary", params: {} }]);
  assert.equal(result.ok, true);
  assert.match(result.summary, /1 active project · 1 open task · 1 overdue/);
});

test("an action the app does not know is reported, not thrown", async () => {
  const { backend } = fakeBackend();
  const [result] = await runActionPlan(backend, [{ id: "make_coffee", params: {} }]);
  assert.equal(result.ok, false);
  assert.match(result.summary, /not something Folio AI can do yet/);
});

test("a failure the backend knows how to word is shown in its words", async () => {
  const { backend } = fakeBackend();
  backend.mutate = async () => { throw new Error("known"); };
  const [result] = await runActionPlan(backend, [{ id: "create_idea", params: { title: "Bees" } }]);
  assert.equal(result.summary, "A friendly sentence.");
});

test("an unknown failure is shown plainly and never leaks the technical message", async () => {
  const { backend } = fakeBackend();
  backend.mutate = async () => { throw new Error("ECONNRESET at 10.0.0.1:5432"); };
  const quiet = console.error;
  console.error = () => {};
  try {
    const [result] = await runActionPlan(backend, [{ id: "create_idea", params: { title: "Bees" } }]);
    assert.equal(result.ok, false);
    assert.doesNotMatch(result.summary, /ECONNRESET|5432/);
    assert.match(result.summary, /Your other work is safe/);
  } finally {
    console.error = quiet;
  }
});

test("a backend can take over steps, and is told once when the plan is done", async () => {
  const { backend } = fakeBackend();
  let after = 0;
  backend.extraStep = async action => {
    if (action.id !== "create_calendar_event") return null;
    throw new ActionExecutionError("Calendar steps need an account.");
  };
  backend.afterPlan = async () => { after++; };
  const results = await runActionPlan(backend, [
    { id: "create_calendar_event", params: { title: "Lunch", date: "2030-01-01", startTime: "12:00", endTime: "13:00" } },
    { id: "create_task", params: { title: "Water" } },
  ]);
  assert.equal(results[0].ok, false);
  assert.equal(results[0].summary, "Calendar steps need an account.");
  assert.equal(results[1].ok, true);
  assert.equal(after, 1);
});

test("a plan that changes nothing about tasks, projects or milestones does not trigger the after-plan work", async () => {
  const { backend } = fakeBackend();
  let after = 0;
  backend.afterPlan = async () => { after++; };
  await runActionPlan(backend, [{ id: "create_idea", params: { title: "Bees" } }]);
  assert.equal(after, 0);
});
