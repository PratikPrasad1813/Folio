import { allowRate, createSession, sameOrigin, securityLog } from "@/lib/auth";
import { databaseOutage } from "@/lib/api-errors";
import { clientIp } from "@/lib/request-origin";
import { DEMO_LIFETIME_MS, DEMO_MAX_ACTIVE, activeDemoCount, createDemoAccount, purgeExpiredDemoAccounts } from "@/lib/demo-workspace";

export const dynamic = "force-dynamic";

/** POST /api/auth/demo: opens a fresh sample workspace that is deleted after 24 hours. */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return Response.json({ error: "Folio blocked that request because it did not come from the Folio app. Please reload the page and try again." }, { status: 403 });
  try {
    if (!await allowRate(`demo:${clientIp(request)}`, 5, 60 * 60_000)) {
      securityLog("demo workspace rate limit reached", request);
      return Response.json({ error: "You’ve opened a few demo workspaces already. Please try again in an hour, or create a free account." }, { status: 429 });
    }
    if (!await allowRate("demo:everyone", 150, 60 * 60_000)) {
      return Response.json({ error: "The demo is very busy right now. Please try again in a little while, or create a free account." }, { status: 429 });
    }
    // Housekeeping first, so old demos never block new visitors.
    if (Math.random() < 0.2) await purgeExpiredDemoAccounts().catch(() => 0);
    if (await activeDemoCount() >= DEMO_MAX_ACTIVE) {
      return Response.json({ error: "The demo is full for the moment. Please try again later, or create a free account." }, { status: 503 });
    }
    const user = await createDemoAccount();
    await createSession(user.id, DEMO_LIFETIME_MS);
    return Response.json({ destination: "/overview" });
  } catch (error) {
    const outage = databaseOutage(error);
    if (outage) return Response.json({ error: outage.userMessage }, { status: 503 });
    console.error("Demo workspace could not be created:", error instanceof Error ? error.name : "error");
    return Response.json({ error: "We couldn’t open the demo right now. Please try again." }, { status: 500 });
  }
}
