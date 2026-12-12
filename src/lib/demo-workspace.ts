/**
 * The one-click demo workspace ("Try Folio without an account").
 *
 * A visitor gets a throwaway account filled with sample data. It has no password and no real
 * email address (so nothing can be sent to it and nobody can sign back in), its session lasts
 * 24 hours, and the whole account is deleted once those 24 hours are up. It cannot connect
 * Google Calendar. Creating one is rate limited per visitor and for the whole site.
 */
import { randomBytes } from "node:crypto";
import { and, count, eq, like, sql } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { ensureSchema } from "@/db/migrate";
import { deleteUserAccount } from "@/lib/account-deletion";
import { seedWorkspace } from "@/lib/seed";
import type { FolioUser } from "@/lib/auth";
import { DEMO_EMAIL_PATTERN, DEMO_LIFETIME_MS, DEMO_PROVIDER } from "@/lib/demo-account";

export { DEMO_LIFETIME_MS, DEMO_PROVIDER, isDemoUser } from "@/lib/demo-account";

/** Most demo workspaces that may exist at once, so a flood of visitors cannot fill the database. */
export const DEMO_MAX_ACTIVE = 400;
const isDemoRow = () => and(eq(users.provider, DEMO_PROVIDER), like(users.email, DEMO_EMAIL_PATTERN));


export async function activeDemoCount(): Promise<number> {
  await ensureSchema();
  const [row] = await db.select({ total: count() }).from(users).where(isDemoRow());
  return row?.total ?? 0;
}

export async function createDemoAccount(): Promise<FolioUser> {
  await ensureSchema();
  const [user] = await db.insert(users).values({
    name: "Aarav Sharma",
    // ".invalid" can never receive mail; the random part makes every demo address unique.
    email: `demo-${randomBytes(12).toString("hex")}@example.invalid`,
    passwordHash: null,
    provider: DEMO_PROVIDER,
    onboardingStep: 3,
    onboardingCompletedAt: new Date(),
  }).returning();
  await seedWorkspace(user.id);
  return user;
}

/** Deletes demo accounts older than 24 hours. Safe to call often; returns how many were removed. */
export async function purgeExpiredDemoAccounts(limit = 25): Promise<number> {
  await ensureSchema();
  // Compared inside the database (its own clock), because created_at is filled in by the database too.
  const expired = await db.select().from(users).where(and(
    isDemoRow(),
    sql`${users.createdAt} < now() - make_interval(secs => ${DEMO_LIFETIME_MS / 1000})`,
  )).limit(limit);
  let removed = 0;
  for (const user of expired) {
    try {
      await deleteUserAccount({ user, confirmation: "delete my account" });
      removed += 1;
    } catch (error) {
      console.error("Demo workspace cleanup failed:", error instanceof Error ? error.name : "error");
    }
  }
  return removed;
}
