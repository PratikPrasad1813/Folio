/**
 * DELETE /api/auth/desktop/token — revoke the presented Bearer token
 * (called by the desktop shell on explicit sign-out; failures are expected
 * and harmless while offline — the token expires server-side anyway).
 */
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { sessions } from "@/db/schema";
import { bearerToken, hashToken } from "@/lib/auth";
import { corsJson, desktopCorsPreflight } from "@/lib/sync-auth";

export const dynamic = "force-dynamic";

export async function OPTIONS(request: Request): Promise<Response> {
  return desktopCorsPreflight(request);
}

export async function DELETE(request: Request) {
  const token = bearerToken(request.headers.get("authorization"));
  if (!token) return corsJson(request, { error: "A Bearer token is required to revoke it." }, 400);
  await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
  return corsJson(request, { ok: true });
}
