import assert from "node:assert/strict";
import { test } from "node:test";
import { WORKSPACE_VIEWS, isWorkspacePath } from "./workspace-paths";

const ID = "5b0b1d7e-1a5c-4b0e-9a55-2d3f6a1c0001";

test("every workspace view and one project are workspace addresses", () => {
  assert.equal(isWorkspacePath("/"), true);
  for (const view of WORKSPACE_VIEWS) {
    assert.equal(isWorkspacePath(`/${view}`), true, view);
    assert.equal(isWorkspacePath(`/${view}/`), true, view);
  }
  assert.equal(isWorkspacePath(`/projects/${ID}`), true);
  assert.equal(isWorkspacePath("/calendar?event=1"), true);
  assert.equal(isWorkspacePath("/settings#integrations"), true);
});

test("made-up addresses are not", () => {
  for (const path of ["/aaa", "/Overview", "/overview/extra", "/tasks/123", `/tasks/${ID}`, "/projects/abc", `/projects/${ID}/more`, "/a/b/c"]) {
    assert.equal(isWorkspacePath(path), false, path);
  }
});
