import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { databaseOutage } from "@/lib/api-errors";
import { allowAuthAttempt, createSession, sameOrigin } from "@/lib/auth";
import { ensureSchema } from "@/db/migrate";
import { DEFAULT_PERSONAL } from "@/lib/personalization";
import { seedWorkspace } from "@/lib/seed";

export const dynamic = "force-dynamic";

/**
 * One-click demo workspace (V3.0).
 *
 * Design notes — this is a real account, so it inherits every workspace
 * isolation rule; what makes it a demo:
 *
 *   · `provider = "demo"` marks the row. Nothing else treats it specially.
 *   · Email is a non-routable `@folio.demo.invalid` address, unique per visit.
 *   · The workspace is seeded with Folio's public example data (the same seed
 *     the screenshots use) — never with anyone else's records.
 *   · The whole account is PURGED 24 hours after creation (lazy purge on the
 *     next demo request + the row is safe to delete at any time: every child
 *     table cascades from folio_users).
 *   · Creation is rate-limited per IP through the shared database-backed
 *     allowAuthAttempt() counter (no in-memory state, works across serverless
 *     instances) and the endpoint is sameOrigin()-guarded like every other
 *     mutation.
 *   · Demo accounts cannot receive emails (no account-created hook) and are
 *     excluded from marketing/transactional sends by their invalid domain.
 */
export async function POST(request: Request) {
  if (!sameOrigin(request)) {
    return Response.json({ error: "Folio blocked that request because it did not come from the Folio app. Please reload the page and try again." }, { status: 403 });
  }
  try {
    await ensureSchema();
    if (!await allowAuthAttempt(request, "demo-workspace")) {
      return Response.json({ error: "Too many demo workspaces from this network. Please try again in 15 minutes." }, { status: 429 });
    }
    // Lazy purge: demo workspaces live for 24 hours. Runs before each creation
    // so the table never accumulates abandoned guests even without the cron.
    await db.delete(users).where(sql`${users.provider} = 'demo' and ${users.createdAt} < now() - interval '24 hours'`);

    const suffix = randomUUID();
    const [user] = await db
      .insert(users)
      .values({
        name: "Guest",
        email: `guest+${suffix}@folio.demo.invalid`,
        provider: "demo",
        weeklyGoal: 14,
        onboardingCompletedAt: new Date(),
        onboardingStep: 10,
        emailVerifiedAt: new Date(),
        personal: { ...DEFAULT_PERSONAL },
      })
      .returning();
    if (!user) {
      return Response.json({ error: "We couldn't prepare a demo workspace just now. Please try again." }, { status: 500 });
    }
    await seedWorkspace(user.id);
    await createSession(user.id);
    return Response.json({ destination: "/overview", ok: true });
  } catch (error) {
    const outage = databaseOutage(error);
    if (outage) {
      console.error("Demo workspace request failed: database unavailable");
      return Response.json({ error: outage.userMessage }, { status: 503 });
    }
    console.error("Demo workspace request failed", error instanceof Error ? error.name : "error");
    return Response.json({ error: "We couldn't prepare a demo workspace just now. Please try again." }, { status: 500 });
  }
}
