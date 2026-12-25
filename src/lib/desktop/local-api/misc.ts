/**
 * The rest of what the app asks its server for, answered on this computer for a local user: the workspace,
 * saved filters, notifications and "delete my data" (Google Calendar is in calendar.ts). Things that only exist
 * with a Folio account answer in plain words that they need one.
 */
import { onDeviceCancel, onDeviceRemove } from "@/lib/desktop/ondevice";
import { loadDesktopWorkspace } from "@/lib/desktop/desktop-workspace";
import { getCachedActivities, getLocalKvJson, LOCAL_KV_KEYS, setLocalKvJson } from "@/lib/desktop/local-db";
import { readLocalUser, deleteLocalUserData } from "@/lib/desktop/local-user";
import { removeAllKeys } from "@/lib/desktop/local-api/ai-keys";
import { removeAllSearchKeys } from "@/lib/desktop/local-api/search-key";
import { removeLocalCalendar } from "@/lib/desktop/local-api/calendar";
import { ok, problem, readBody } from "@/lib/desktop/local-api/respond";
import { forgetAllFiles } from "@/lib/folio-ai/attachment-store";
import { BYOK_PROVIDERS, isBYOKProviderId } from "@/lib/folio-ai/provider-catalog";
import { joinWords } from "@/lib/folio-ai/provider-names";
import { DEFAULT_NOTIFICATION_PREFERENCES } from "@/lib/notifications";
import { filterKind, parseFilters, savedName, SearchInputError, UUID_PATTERN, type SavedFilter } from "@/lib/search-types";

const MAX_FILTERS = 30;

/* -------------------------------- workspace -------------------------------- */

export async function workspace(url: URL): Promise<Response> {
  const data = await loadDesktopWorkspace();
  if (!data) return problem("Your workspace is not ready yet. Try again in a moment.", 503);
  const task = url.searchParams.get("taskActivity");
  const project = url.searchParams.get("projectActivity");
  if (task || project) {
    const all = await getCachedActivities();
    const activities = all.filter(entry => (task ? entry.taskId === task : entry.projectId === project)).slice(0, 60);
    return ok({ activities });
  }
  const user = await readLocalUser();
  return ok({ ...data, user: { ...data.user, timezone: user?.timezone || "UTC" } });
}

/* ---------------------------------- filters --------------------------------- */

async function readFilters(): Promise<SavedFilter[]> {
  const stored = await getLocalKvJson<SavedFilter[] | null>(LOCAL_KV_KEYS.filters, null);
  return Array.isArray(stored) ? stored : [];
}

export async function listFilters(url: URL): Promise<Response> {
  const kind = filterKind(url.searchParams.get("kind"));
  const filters = (await readFilters()).filter(entry => entry.kind === kind).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, MAX_FILTERS);
  return ok({ filters });
}

export async function createFilter(request: Request): Promise<Response> {
  const body = await readBody(request, 20_000);
  const kind = filterKind(body.kind);
  const name = savedName(body.name);
  const config = parseFilters(kind, body.config);
  const all = await readFilters();
  const mine = all.filter(entry => entry.kind === kind);
  if (mine.length >= MAX_FILTERS) throw new SearchInputError("You can save up to 30 filters per page. Remove one to make room.", 409);
  if (mine.some(entry => entry.name.toLowerCase() === name.toLowerCase())) throw new SearchInputError("You already have a saved filter with this name.", 409);
  const filter: SavedFilter = { id: crypto.randomUUID(), kind, name, config, createdAt: new Date().toISOString() };
  await setLocalKvJson(LOCAL_KV_KEYS.filters, [filter, ...all]);
  return ok({ filter }, 201);
}

export async function deleteFilter(url: URL): Promise<Response> {
  const id = url.searchParams.get("id");
  if (!id || !UUID_PATTERN.test(id)) throw new SearchInputError("Invalid saved filter ID.");
  const all = await readFilters();
  if (!all.some(entry => entry.id === id)) throw new SearchInputError("Saved filter not found.", 404);
  await setLocalKvJson(LOCAL_KV_KEYS.filters, all.filter(entry => entry.id !== id));
  return ok({ deleted: true });
}

/* ------------------------------- notifications ------------------------------ */

/** There is nothing to deliver: reminders and notifications are sent by Folio's server. */
export async function notifications(method: string, subpath: string): Promise<Response> {
  const user = await readLocalUser();
  const timezone = user?.timezone || "UTC";
  if (method === "GET") {
    if (subpath === "") return ok({ notifications: [], unreadCount: 0, total: 0, hasMore: false, timezone });
    if (subpath === "/unread-count") return ok({ unreadCount: 0 });
    if (subpath === "/reminders") return ok({ reminders: [] });
    if (subpath === "/preferences") return ok({ preferences: { ...DEFAULT_NOTIFICATION_PREFERENCES, enabled: false, timezone, timezoneAutoDetected: true }, scheduler: null });
  }
  if (method === "POST" && subpath === "/mark-all-read") return ok({ updated: 0, unreadCount: 0 });
  if (method === "POST" && subpath === "/process") return ok({ result: { created: 0, queued: 0, released: 0 }, scheduler: null });
  if (method === "DELETE" && subpath === "") return ok({ deleted: 0, unreadCount: 0 });
  return problem("Reminders and notifications need a Folio account. You are using Folio on this computer only.", 404, "needs_account");
}

/* ------------------------------ delete my data ------------------------------ */

/**
 * DELETE /api/account for a local user: removes everything Folio kept on this computer, including saved AI keys.
 * The keys go first. If one cannot be removed from the password store nothing else is deleted, so the person is
 * never told "deleted" while a key is still there, and can try again.
 */
/** Stops Folio AI and deletes its downloaded files. Best effort. */
async function removeOnDeviceFiles(): Promise<void> {
  try {
    await onDeviceCancel();
    await onDeviceRemove();
  } catch {
    // Not running in the desktop app, or the files are in use: they can be removed in AI Settings.
  }
}

export async function deleteEverything(): Promise<Response> {
  try {
    const filesCleared = await forgetAllFiles();
    const stuck = await removeAllKeys();
    if (stuck.length) {
      const names = joinWords(stuck.map(id => (isBYOKProviderId(id) ? BYOK_PROVIDERS[id].shortLabel : id)));
      return problem(`Folio could not remove your saved AI key for ${names} from this computer’s password store, so your projects and other data were not deleted yet. Unlock your password store and try again, or remove the entries named “Folio AI” from it yourself.`, 500, "key_not_removed");
    }
    if (!await removeAllSearchKeys()) {
      return problem("Folio could not remove your saved web-search key from this computer’s password store, so your projects and other data were not deleted yet. Unlock your password store and try again, or remove the entries named “Folio AI” from it yourself.", 500, "key_not_removed");
    }
    if (!await removeLocalCalendar()) {
      return problem("Folio could not remove your Google Calendar key from this computer’s password store, so your projects and other data were not deleted yet. Unlock your password store and try again, or remove the entries named “Folio AI” from it yourself.", 500, "key_not_removed");
    }
    if (!filesCleared) {
      return problem("Folio could not remove the copies of the files you attached in Folio AI, so your projects and other data were not deleted yet. Please try again.", 500, "files_not_removed");
    }
    // Folio AI's downloaded files are not personal data, so a problem here never stops the rest from being deleted.
    await removeOnDeviceFiles();
    await deleteLocalUserData();
    return ok({ ok: true, message: "Everything Folio kept on this computer was deleted." });
  } catch {
    return problem("Folio could not delete everything on this computer. Some of your data may still be here. Please try again.", 500, "delete_failed");
  }
}
