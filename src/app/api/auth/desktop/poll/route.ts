/**
 * POST /api/auth/desktop/poll { secret } — how the desktop app collects a Google
 * or GitHub sign-in that was approved in the browser, even when the browser could
 * not open the `folio://` link. Only the app that started the sign-in knows the
 * secret. The request is used up the moment it succeeds.
 */
import { and, eq, gt } from "drizzle-orm";
import { db } from "@/db";
import { desktopAuthHandoffs, users } from "@/db/schema";
import { ensureSchema } from "@/db/migrate";
import { publicUser } from "@/lib/auth";
import { apiFailure } from "@/lib/api-errors";
import { approvedHandoff, FLOW_SECRET, flowIdFromSecret } from "@/lib/desktop-handoff";
import { corsJson, desktopCorsHeaders, desktopCorsPreflight, mintDesktopSessionToken } from "@/lib/sync-auth";

export const dynamic = "force-dynamic";

export async function OPTIONS(request: Request): Promise<Response> {
  return desktopCorsPreflight(request);
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as { secret?: unknown } | null;
    const secret = typeof body?.secret === "string" && FLOW_SECRET.test(body.secret) ? body.secret : null;
    if (!secret) return corsJson(request, { error: "A valid sign-in request is required." }, 400);
    await ensureSchema();
    const [handoff] = await db.delete(desktopAuthHandoffs)
      .where(and(
        eq(desktopAuthHandoffs.destination, approvedHandoff(await flowIdFromSecret(secret))),
        gt(desktopAuthHandoffs.expiresAt, new Date()),
      ))
      .returning({ userId: desktopAuthHandoffs.userId });
    if (!handoff) return corsJson(request, { ready: false });
    const [user] = await db.select().from(users).where(eq(users.id, handoff.userId)).limit(1);
    if (!user) return corsJson(request, { error: "This account no longer exists." }, 401);
    const { token, expiresAt } = await mintDesktopSessionToken(user.id);
    return corsJson(request, { ready: true, user: publicUser(user), token, expiresAt });
  } catch (error) {
    return apiFailure(error, "Folio couldn’t finish signing you in. Please try again.", { headers: desktopCorsHeaders(request) });
  }
}
