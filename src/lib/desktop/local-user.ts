"use client";

/**
 * Who a "Folio local user" is, and what happens to their work on this computer.
 *
 * A local user has no account. They get a random id that exists only here, a name they chose,
 * and all of their projects, tasks, ideas and AI chats live in folio.db on this computer.
 * If they later sign in to an account, they may add that work to the account (their choice).
 */
import type { User } from "@/lib/types";
import { DEFAULT_PERSONAL, personalAddress } from "@/lib/personalization";
import {
  LOCAL_KV_KEYS,
  deleteLocalKv,
  enqueueMutation,
  getLocalDb,
  getLocalKv,
  getLocalKvJson,
  initLocalDb,
  listLocalWorkspace,
  localRowToWire,
  nextLocalMutationStamp,
  setLocalKv,
  setLocalKvJson,
} from "@/lib/desktop/local-db";
import { LOCAL_PROVIDER } from "@/lib/desktop/local-mode";
import type { SyncEntityRow, SyncEntityType } from "@/lib/sync-protocol";

const DEFAULT_WEEKLY_GOAL = 12;

function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, char => {
    const random = (Math.random() * 16) | 0;
    return (char === "x" ? random : (random & 0x3) | 0x8).toString(16);
  });
}

/** The name a local user typed, made safe to show: one line, at most 80 characters, never empty. */
export function cleanLocalName(raw: unknown): string {
  const text = typeof raw === "string" ? raw.replace(/[\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) : "";
  return text || "Folio user";
}

function profileFor(id: string, name: string, timezone: string): User {
  const personal = { ...DEFAULT_PERSONAL };
  return {
    id,
    name,
    email: "",
    provider: LOCAL_PROVIDER,
    weeklyGoal: DEFAULT_WEEKLY_GOAL,
    personal,
    greetingName: personalAddress(name, personal),
    // A new local user is asked the same welcome questions as an account. See markLocalOnboarded.
    onboardingCompleted: false,
    emailVerified: true,
    guideDismissed: false,
    hasPassword: false,
    timezone,
  };
}

function deviceTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/** True once the local user has answered (or skipped) the welcome questions. */
export async function isLocalOnboarded(): Promise<boolean> {
  await initLocalDb();
  return (await getLocalKv(LOCAL_KV_KEYS.onboarded)) !== null;
}

/**
 * Remembers that the welcome questions are done. Their answers live in the profile on this computer; this only
 * records that they should not be asked again.
 */
export async function markLocalOnboarded(): Promise<void> {
  await initLocalDb();
  await setLocalKv(LOCAL_KV_KEYS.onboarded, new Date().toISOString());
}

/** The local user already on this computer, if there is one. */
export async function readLocalUser(): Promise<User | null> {
  await initLocalDb();
  const id = await getLocalKv(LOCAL_KV_KEYS.userId);
  if (!id) return null;
  // Whether the welcome questions were answered is kept apart from the profile, so someone who used Folio before
  // those questions existed (their profile says "done") is asked them once.
  const onboardingCompleted = await isLocalOnboarded();
  try {
    const raw = await getLocalKv(LOCAL_KV_KEYS.profile);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === "object" && (parsed as User).id === id) return { ...(parsed as User), onboardingCompleted };
  } catch {
    // A damaged profile is rebuilt below; the work itself is keyed by the id and is not touched.
  }
  return { ...profileFor(id, "Folio user", deviceTimezone()), onboardingCompleted };
}

/** What a local user told Folio in the welcome questions, to offer as a starting point when they sign in to a new account. */
export interface LocalAnswers {
  personal: User["personal"];
  timezone: string;
  weeklyGoal: number;
}

/** The local user's answers, or null when there is no local user or they never answered the questions. */
export async function readLocalAnswers(): Promise<LocalAnswers | null> {
  const user = await readLocalUser();
  if (!user || !user.onboardingCompleted) return null;
  return { personal: { ...DEFAULT_PERSONAL, ...user.personal }, timezone: user.timezone || deviceTimezone(), weeklyGoal: user.weeklyGoal || DEFAULT_WEEKLY_GOAL };
}

/**
 * The local user for this computer. The first time, a new one is created; afterwards the same one is
 * used again (so signing out of local mode and back in finds the same work).
 */
export async function ensureLocalUser(name: string): Promise<User> {
  const existing = await readLocalUser();
  const cleaned = cleanLocalName(name);
  if (existing) {
    const user = name.trim() && existing.name !== cleaned ? { ...existing, name: cleaned, greetingName: personalAddress(cleaned, existing.personal) } : existing;
    await setLocalKv(LOCAL_KV_KEYS.profile, JSON.stringify(user));
    return user;
  }
  const user = profileFor(newId(), cleaned, deviceTimezone());
  await setLocalKv(LOCAL_KV_KEYS.userId, user.id);
  await setLocalKv(LOCAL_KV_KEYS.profile, JSON.stringify(user));
  return user;
}

const WORK_TABLES: Record<SyncEntityType, string> = {
  projects: "local_projects",
  tasks: "local_tasks",
  milestones: "local_milestones",
  subtasks: "local_subtasks",
  ideas: "local_ideas",
};

/** The order a copy has to be added in: a task needs its project and milestone to exist first. */
const COPY_ORDER: SyncEntityType[] = ["projects", "milestones", "tasks", "subtasks", "ideas"];

const ADOPT_PREFIX = "local_adopt:";

/** True once the person has answered "add my work on this computer to this account?" for that account. */
export async function adoptionAnswered(accountUserId: string): Promise<boolean> {
  await initLocalDb();
  return (await getLocalKv(`${ADOPT_PREFIX}${accountUserId}`)) !== null;
}

export async function answerAdoption(accountUserId: string): Promise<void> {
  await initLocalDb();
  await setLocalKv(`${ADOPT_PREFIX}${accountUserId}`, new Date().toISOString());
}

/** How many items of work a local user has on this computer (0 when there is no local user). */
export async function countLocalWork(): Promise<number> {
  await initLocalDb();
  const id = await getLocalKv(LOCAL_KV_KEYS.userId);
  if (!id) return 0;
  const work = await listLocalWorkspace(id);
  return work.projects.length + work.tasks.length + work.milestones.length + work.subtasks.length + work.ideas.length;
}

/**
 * Makes the local user's work part of an account: each item is now owned by the account and is
 * queued to be sent to it the next time the app syncs. The copy on this computer is moved, not
 * duplicated, so the account has one copy and so does this computer.
 * Returns how many items were added.
 */
export async function adoptLocalWork(accountUserId: string): Promise<number> {
  await initLocalDb();
  const localId = await getLocalKv(LOCAL_KV_KEYS.userId);
  if (!localId || localId === accountUserId) return 0;
  const db = await getLocalDb();
  let added = 0;
  const moved: Record<string, string[]> = await getLocalKvJson<Record<string, string[]>>(LOCAL_KV_KEYS.adopted, {});
  try {
    for (const kind of COPY_ORDER) {
      const table = WORK_TABLES[kind];
      const rows = await db.select<Record<string, unknown>[]>(`SELECT * FROM ${table} WHERE user_id = $1 AND (deleted_at IS NULL OR deleted_at = '')`, [localId]);
      for (const row of rows) {
        const stamp = nextLocalMutationStamp();
        const wire = { ...localRowToWire(kind, { ...row, user_id: accountUserId, updated_at: stamp }), deleted_at: null } as SyncEntityRow;
        // Queue it first. If that fails nothing has moved, so an item is never owned by the account without
        // being on its way there.
        await enqueueMutation(kind, String(row.id), "INSERT", wire, stamp);
        await db.execute(`UPDATE ${table} SET user_id = $1, updated_at = $2 WHERE id = $3`, [accountUserId, stamp, String(row.id)]);
        (moved[kind] ||= []).push(String(row.id));
        added += 1;
      }
    }
  } finally {
    // Remember what moved (even after a partial run) so anything not yet sent can be given back on sign-out.
    if (added > 0) await setLocalKvJson(LOCAL_KV_KEYS.adopted, moved).catch(() => {});
  }
  // Only the work moves. The local user's AI chats and AI keys stay on this computer, available in local mode.
  return added;
}

/**
 * Removes everything that belongs to the local user from this computer: their work, their AI chats and their
 * saved settings. The AI keys are removed by the caller (they live in the computer's password store, not in the database).
 */
export async function deleteLocalUserData(): Promise<void> {
  await initLocalDb();
  const db = await getLocalDb();
  await db.execute("DELETE FROM local_kv WHERE key LIKE $1", [`${ADOPT_PREFIX}%`]);
  const id = await getLocalKv(LOCAL_KV_KEYS.userId);
  if (id) {
    for (const table of Object.values(WORK_TABLES)) await db.execute(`DELETE FROM ${table} WHERE user_id = $1`, [id]);
    for (const table of ["local_ai_messages", "local_ai_tasks", "local_ai_conversations"]) {
      await db.execute(`DELETE FROM ${table} WHERE user_id = $1`, [id]);
    }
  }
  for (const key of Object.values(LOCAL_KV_KEYS)) await deleteLocalKv(key);
  // Deleted rows can stay inside the database file until it is compacted. This is best effort: the rows are gone
  // either way, and a database that is busy or locked simply keeps the old pages a little longer.
  for (const statement of ["PRAGMA wal_checkpoint(TRUNCATE);", "VACUUM;", "PRAGMA wal_checkpoint(TRUNCATE);"]) {
    await db.execute(statement).catch(() => undefined);
  }
}
