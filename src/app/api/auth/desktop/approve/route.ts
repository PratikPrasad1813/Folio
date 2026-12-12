/**
 * POST /api/auth/desktop/approve — the person's own "yes" (or "no") in the
 * browser, after Google or GitHub confirmed who they are. Same-origin only, and
 * it needs the one-time code that only that browser tab was given.
 */
import { and, eq, gt, like } from "drizzle-orm";
import { db } from "@/db";
import { desktopAuthHandoffs } from "@/db/schema";
import { ensureSchema } from "@/db/migrate";
import { allowAuthAttempt, hashToken, sameOrigin, securityLog } from "@/lib/auth";
import { apiFailure } from "@/lib/api-errors";
import { approvedHandoff, FLOW_SECRET } from "@/lib/desktop-handoff";

export const dynamic = "force-dynamic";

const EXPIRED = "This sign-in request has expired. Go back to Folio Desktop and start again.";

export async function POST(request: Request) {
  if (!sameOrigin(request)) return Response.json({ error: "This sign-in request could not be verified." }, { status: 403 });
  try {
    const body = (await request.json().catch(() => null)) as { code?: unknown; approve?: unknown } | null;
    const code = typeof body?.code === "string" && FLOW_SECRET.test(body.code) ? body.code : null;
    if (!code) return Response.json({ error: EXPIRED }, { status: 400 });
    if (!await allowAuthAttempt(request, "desktop-approve")) return Response.json({ error: "Too many attempts. Please try again in 15 minutes." }, { status: 429 });
    await ensureSchema();
    const mine = and(
      eq(desktopAuthHandoffs.tokenHash, hashToken(code)),
      like(desktopAuthHandoffs.destination, "desktop:pending:%"),
      gt(desktopAuthHandoffs.expiresAt, new Date()),
    );
    const [handoff] = await db.select().from(desktopAuthHandoffs).where(mine).limit(1);
    if (!handoff) return Response.json({ error: EXPIRED }, { status: 410 });
    if (body?.approve !== true) {
      await db.delete(desktopAuthHandoffs).where(mine);
      securityLog("desktop sign-in declined", request);
      return Response.json({ ok: true, approved: false });
    }
    const flowId = handoff.destination.slice("desktop:pending:".length);
    await db.update(desktopAuthHandoffs).set({ destination: approvedHandoff(flowId) }).where(mine);
    securityLog("desktop sign-in approved", request);
    return Response.json({ ok: true, approved: true });
  } catch (error) {
    return apiFailure(error, "Folio couldn’t finish that. Please try again.");
  }
}
