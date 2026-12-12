/**
 * POST /api/auth/desktop/exchange { code, secret } — finish a desktop sign-in
 * that arrived through the `folio://auth?code=` link.
 *
 * Both halves are needed: the one-time code the browser was given, and the secret
 * of the app that started the sign-in. A link that this app did not ask for can
 * therefore never switch it to somebody else's account.
 *
 *   - CORS-restricted to the Tauri webview origins (+ localhost dev),
 *   - no cookie; the response carries the profile and a 90-day Bearer token,
 *   - the row is deleted as it is used, so nothing can be replayed.
 */

import { and, eq, gt } from "drizzle-orm";
import { db } from "@/db";
import { desktopAuthHandoffs, users } from "@/db/schema";
import { ensureSchema } from "@/db/migrate";
import { hashToken, publicUser } from "@/lib/auth";
import { approvedHandoff, FLOW_SECRET, flowIdFromSecret, OUTDATED_DESKTOP_MESSAGE } from "@/lib/desktop-handoff";
import { corsJson, desktopCorsPreflight, mintDesktopSessionToken } from "@/lib/sync-auth";

export const dynamic = "force-dynamic";

export async function OPTIONS(request: Request): Promise<Response> {
  return desktopCorsPreflight(request);
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return corsJson(request, { error: "A valid sign-in code is required." }, 400);
  }
  const input = (body && typeof body === "object" ? body : {}) as { code?: unknown; secret?: unknown };
  const code = typeof input.code === "string" && FLOW_SECRET.test(input.code) ? input.code : null;
  if (!code) return corsJson(request, { error: "A valid sign-in code is required." }, 400);
  const secret = typeof input.secret === "string" && FLOW_SECRET.test(input.secret) ? input.secret : null;
  if (!secret) return corsJson(request, { error: OUTDATED_DESKTOP_MESSAGE }, 400);

  await ensureSchema();
  const [handoff] = await db.delete(desktopAuthHandoffs)
    .where(and(
      eq(desktopAuthHandoffs.tokenHash, hashToken(code)),
      eq(desktopAuthHandoffs.destination, approvedHandoff(await flowIdFromSecret(secret))),
      gt(desktopAuthHandoffs.expiresAt, new Date()),
    ))
    .returning({ userId: desktopAuthHandoffs.userId });
  if (!handoff) {
    return corsJson(request, { error: "This sign-in code expired or was already used." }, 401);
  }

  const [user] = await db.select().from(users).where(eq(users.id, handoff.userId)).limit(1);
  if (!user) {
    return corsJson(request, { error: "This account no longer exists." }, 401);
  }

  const { token, expiresAt } = await mintDesktopSessionToken(user.id);
  return corsJson(request, {
    user: publicUser(user),
    token,
    expiresAt,
  });
}
