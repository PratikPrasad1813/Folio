/**
 * Which addresses belong to the workspace. Any other address gets the "page not found" screen,
 * not the sidebar with the Overview inside it.
 */
export const WORKSPACE_VIEWS: readonly string[] = ["overview", "projects", "tasks", "ideas", "calendar", "ai", "settings"];

export const PROJECT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True for "/", a workspace view, or one project (`/projects/<id>`). Accepts a query or #part. */
export function isWorkspacePath(path: string): boolean {
  const [view, id, ...rest] = path.split(/[?#]/)[0].split("/").filter(Boolean);
  if (view === undefined) return true;
  if (!WORKSPACE_VIEWS.includes(view) || rest.length > 0) return false;
  return id === undefined || (view === "projects" && PROJECT_ID.test(id));
}
