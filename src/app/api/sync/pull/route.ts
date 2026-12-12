/**
 * GET /api/sync/pull?since=<ISO_TIMESTAMP> — delta download for the desktop
 * sync engine.
 *
 * Returns every row owned by the authenticated user that THIS SERVER changed
 * after `since` (`server_modified_at > since`), INCLUDING soft-deleted rows
 * (tombstones) so that deletions propagate to every device. Omitting `since`
 * performs a full snapshot (first launch on a new device).
 *
 * The cursor is the server's own clock, not the editing device's. A change
 * made offline on one computer and uploaded hours later is therefore still
 * delivered to every other computer, even though its `updated_at` (the edit
 * time used for Last-Write-Wins) is old.
 *
 * The response also carries:
 *   - server_time  — the cursor to persist as last_pulled_at. When the answer
 *                    was cut short (`has_more: true`) it points just before the
 *                    last delivered row and the client asks again straight away;
 *                    otherwise it is slightly in the past (see finishedCursor),
 *                    so a row whose transaction was still open is not missed.
 *   - has_more     — true when at least one kind of row hit the page size
 *   - profile      — the user snapshot that drives the local-first UI shell
 *   - activities   — the latest activity-feed rows (display-only)
 *
 * Re-delivered rows are harmless: applying them is idempotent.
 */

import { and, asc, desc, eq, gt, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { ensureSchema } from "@/db/migrate";
import { activities, ideas, milestones, notificationPreferences, projects, subtasks, tasks } from "@/db/schema";
import { publicUser } from "@/lib/auth";
import { syncUser, unauthorized, corsJson, desktopCorsHeaders, desktopCorsPreflight } from "@/lib/sync-auth";
import { apiFailure } from "@/lib/api-errors";
import { parseIsoTimestamp, type SyncPullResponse, type SyncEntityRows } from "@/lib/sync-protocol";
import { continuationCursor, finishedCursor, SYNC_PULL_PAGE_SIZE } from "@/lib/sync-safety";

export const dynamic = "force-dynamic";

/** CORS preflight for the desktop shell (cross-origin Tauri webview). */
export async function OPTIONS(request: Request): Promise<Response> {
  return desktopCorsPreflight(request);
}

function iso(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

async function handlePull(request: Request): Promise<Response> {
  const user = await syncUser(request);
  if (!user) return unauthorized("Please sign in to sync your workspace.", request);

  const params = new URL(request.url).searchParams;
  for (const key of params.keys()) {
    if (key !== "since") {
      return corsJson(request, { error: "Unknown sync parameter." }, 400);
    }
  }
  const sinceRaw = params.get("since");
  const since = sinceRaw === null ? null : parseIsoTimestamp(sinceRaw);
  if (sinceRaw !== null && !since) {
    return corsJson(request, { error: "The since parameter must be an ISO-8601 timestamp." }, 400);
  }
  const sinceDate = since ? new Date(since) : null;

  await ensureSchema();
  const pullStartedAt = new Date();

  /** One page of one kind of row, oldest server change first. */
  const page = <T extends { userId: PgColumn; serverModifiedAt: PgColumn; id: PgColumn }>(table: T) => {
    const conditions: SQL[] = [eq(table.userId, user.id)];
    if (sinceDate) conditions.push(gt(table.serverModifiedAt, sinceDate));
    return and(...conditions);
  };

  try {
    const [projectRows, taskRows, milestoneRows, subtaskRows, ideaRows, activityRows, [regional]] = await Promise.all([
      db.select().from(projects).where(page(projects)).orderBy(asc(projects.serverModifiedAt), asc(projects.id)).limit(SYNC_PULL_PAGE_SIZE),
      db.select().from(tasks).where(page(tasks)).orderBy(asc(tasks.serverModifiedAt), asc(tasks.id)).limit(SYNC_PULL_PAGE_SIZE),
      db.select().from(milestones).where(page(milestones)).orderBy(asc(milestones.serverModifiedAt), asc(milestones.id)).limit(SYNC_PULL_PAGE_SIZE),
      db.select().from(subtasks).where(page(subtasks)).orderBy(asc(subtasks.serverModifiedAt), asc(subtasks.id)).limit(SYNC_PULL_PAGE_SIZE),
      db.select().from(ideas).where(page(ideas)).orderBy(asc(ideas.serverModifiedAt), asc(ideas.id)).limit(SYNC_PULL_PAGE_SIZE),
      db.select().from(activities).where(eq(activities.userId, user.id)).orderBy(desc(activities.createdAt)).limit(40),
      db.select({ timezone: notificationPreferences.timezone }).from(notificationPreferences).where(eq(notificationPreferences.userId, user.id)).limit(1),
    ]);

    // If any kind filled its page there may be more. The next request must start
    // before the earliest "last row" of the full pages, so nothing is skipped.
    const fullPages = [projectRows, taskRows, milestoneRows, subtaskRows, ideaRows]
      .filter((rows) => rows.length >= SYNC_PULL_PAGE_SIZE)
      .map((rows) => rows[rows.length - 1].serverModifiedAt.getTime());
    const hasMore = fullPages.length > 0;
    const serverTime = hasMore ? continuationCursor(new Date(Math.min(...fullPages))) : finishedCursor(pullStartedAt);

    const changes: SyncEntityRows = {
      projects: projectRows.map((row) => ({
        id: row.id,
        user_id: row.userId,
        name: row.name,
        description: row.description,
        status: row.status,
        priority: row.priority,
        color: row.color,
        icon: row.icon,
        category: row.category,
        start_date: row.startDate,
        due_date: row.dueDate,
        favorite: row.favorite,
        archived: row.archived,
        created_at: row.createdAt.toISOString(),
        updated_at: row.updatedAt.toISOString(),
        deleted_at: iso(row.deletedAt),
      })),
      tasks: taskRows.map((row) => ({
        id: row.id,
        user_id: row.userId,
        project_id: row.projectId,
        milestone_id: row.milestoneId,
        title: row.title,
        description: row.description,
        notes: row.notes,
        status: row.status,
        completed: row.completed,
        priority: row.priority,
        start_date: row.startDate,
        due_date: row.dueDate,
        labels: row.labels,
        estimate_minutes: row.estimateMinutes,
        completed_at: iso(row.completedAt),
        created_at: row.createdAt.toISOString(),
        updated_at: row.updatedAt.toISOString(),
        deleted_at: iso(row.deletedAt),
      })),
      milestones: milestoneRows.map((row) => ({
        id: row.id,
        user_id: row.userId,
        project_id: row.projectId,
        title: row.title,
        description: row.description,
        due_date: row.dueDate,
        completed: row.completed,
        completed_at: iso(row.completedAt),
        created_at: row.createdAt.toISOString(),
        updated_at: row.updatedAt.toISOString(),
        deleted_at: iso(row.deletedAt),
      })),
      subtasks: subtaskRows.map((row) => ({
        id: row.id,
        user_id: row.userId,
        task_id: row.taskId,
        title: row.title,
        completed: row.completed,
        completed_at: iso(row.completedAt),
        position: row.position,
        created_at: row.createdAt.toISOString(),
        updated_at: row.updatedAt.toISOString(),
        deleted_at: iso(row.deletedAt),
      })),
      ideas: ideaRows.map((row) => ({
        id: row.id,
        user_id: row.userId,
        title: row.title,
        description: row.description,
        category: row.category,
        color: row.color,
        status: row.status,
        created_at: row.createdAt.toISOString(),
        updated_at: row.updatedAt.toISOString(),
        deleted_at: iso(row.deletedAt),
      })),
    };

    const response: SyncPullResponse = {
      server_time: serverTime,
      has_more: hasMore,
      changes,
      profile: { ...publicUser(user), timezone: regional?.timezone || "UTC" },
      activities: activityRows.map((row) => ({
        id: row.id,
        text: row.text,
        type: row.type,
        projectId: row.projectId,
        taskId: row.taskId,
        createdAt: row.createdAt.toISOString(),
      })),
    };
    return corsJson(request, response);
  } catch (error) {
    console.error("Sync pull failed:", error);
    return apiFailure(error, "Folio could not download your latest changes. Your work on this computer is safe. It will try again in a minute.", { headers: desktopCorsHeaders(request) });
  }
}

export async function GET(request: Request): Promise<Response> {
  try {
    return await handlePull(request);
  } catch (error) {
    // Anything thrown outside the data queries (sign-in lookup, schema check) must still
    // answer with JSON + CORS headers, otherwise the desktop app sees a opaque network error.
    return apiFailure(error, "Folio could not download your latest changes. Your work on this computer is safe. It will try again in a minute.", { headers: desktopCorsHeaders(request) });
  }
}
