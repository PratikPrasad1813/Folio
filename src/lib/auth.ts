import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { and, eq, gt, sql } from "drizzle-orm";
import { db, DatabaseUnavailableError } from "@/db";
import { authRateLimits, sessions, users } from "@/db/schema";
import { ensureSchema } from "@/db/migrate";
import { DEFAULT_PERSONAL, personalAddress } from "@/lib/personalization";
import { bearerToken, clientIp } from "@/lib/request-origin";

export { bearerToken, emailOrigin, requestOrigin, sameOrigin } from "@/lib/request-origin";

// Compatible with the opaque folio_session and scrypt format in 8f0069e.
const scryptAsync = promisify(scrypt);
export const SESSION_COOKIE = "folio_session";
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
export type FolioUser = typeof users.$inferSelect;
export class AuthenticationError extends Error {
  constructor() { super("Your session has expired. Please sign in again."); }
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const key = await scryptAsync(password, salt, 64) as Buffer;
  return `${salt}:${key.toString("hex")}`;
}
export async function verifyPassword(password: string, stored: string) {
  const [salt, hash, extra] = stored.split(":");
  if (extra || !/^[a-f0-9]{32}$/i.test(salt || "") || !/^[a-f0-9]{128}$/i.test(hash || "")) return false;
  const key = await scryptAsync(password, salt, 64) as Buffer;
  return timingSafeEqual(Buffer.from(hash, "hex"), key);
}

export async function userFromToken(token: string | undefined): Promise<FolioUser | null> {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  await ensureSchema();
  const [row] = await db.select({ user: users }).from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, new Date()))).limit(1);
  return row?.user ?? null;
}

/**
 * The signed-in user for the current request.
 *
 * DYNAMIC_SERVER_USAGE CONTRACT (post-mortem #1): the `cookies()` and
 * `headers()` calls below must NEVER be wrapped in try…catch, not even when
 * the caught error is rethrown. `cookies()`/`headers()` signal Next.js's
 * switch to dynamic rendering by throwing an internal bail-out exception;
 * intercepting that exception aborts the switch and crashes production
 * renders with a 500 (digest `DYNAMIC_SERVER_USAGE`). Only the DATABASE
 * work is guarded — by `currentUserSafe()` below.
 *
 * Dual-auth resolution order (desktop-first):
 *   1. `Authorization: Bearer <token>` — the desktop shell and API clients.
 *   2. The `folio_session` cookie — the web browser.
 */
export const currentUser = cache(async (): Promise<FolioUser | null> => {
  // Bare dynamic-API reads — never inside try…catch (see above).
  const bearer = bearerToken((await headers()).get("authorization"));
  if (bearer) return userFromToken(bearer);
  return userFromToken((await cookies()).get(SESSION_COOKIE)?.value);
});

/**
 * Like `currentUser`, but reports an unreachable or misconfigured database
 * instead of throwing, so auth pages can render a fix-it notice rather than a
 * hard 500 (see the Docs chapter “Environment & database”).
 *
 * The dynamic-API reads happen BEFORE the try block: only database failures
 * are classified here, so the Next.js dynamic bail-out always propagates.
 */
export async function currentUserSafe(): Promise<{ user: FolioUser | null; dbError: DatabaseUnavailableError | null }> {
  const bearer = bearerToken((await headers()).get("authorization"));
  const token = bearer ?? (await cookies()).get(SESSION_COOKIE)?.value;
  try {
    return { user: await userFromToken(token), dbError: null };
  } catch (error) {
    if (error instanceof DatabaseUnavailableError) return { user: null, dbError: error };
    throw error;
  }
}

/**
 * Server-Component / page helper: resolves the signed-in user or cleanly
 * redirects the browser to `/login` (post-mortem #2 — an unauthenticated
 * visitor must never crash a render with an escaped AuthenticationError).
 * Only `/api/*` endpoints should throw a 401 instead — use `requireUser()`.
 */
export async function getUser(): Promise<FolioUser> {
  const user = await currentUser();
  if (!user) redirect("/login");
  return user;
}

/**
 * API-route helper: resolves the signed-in user or throws the 401-able
 * `AuthenticationError`. Route handlers translate it into a JSON 401
 * response; it must never leak into a Server Component render (use
 * `getUser()` there, which redirects instead of throwing).
 */
export async function requireUser(): Promise<FolioUser> {
  const user = await currentUser();
  if (!user) throw new AuthenticationError();
  return user;
}

export async function sessionTokenHash() {
  const bearer = bearerToken((await headers()).get("authorization"));
  const token = bearer ?? (await cookies()).get(SESSION_COOKIE)?.value;
  return token ? hashToken(token) : null;
}
function cookieOptions(expires: Date) {
  return { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/", expires };
}
export async function createSession(userId: string, lifetimeMs = SESSION_MS) {
  await destroySession(); // Never reuse a previous provider's browser session.
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + Math.min(lifetimeMs, SESSION_MS));
  await db.insert(sessions).values({ userId, tokenHash: hashToken(token), expiresAt });
  (await cookies()).set(SESSION_COOKIE, token, cookieOptions(expiresAt));
}
export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token && /^[a-f0-9]{64}$/.test(token)) await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
  jar.set(SESSION_COOKIE, "", { ...cookieOptions(new Date(0)), maxAge: 0 });
}
export async function renewSession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return false;
  const expiresAt = new Date(Date.now() + SESSION_MS);
  const rows = await db.update(sessions).set({ expiresAt })
    .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, new Date())))
    .returning({ id: sessions.id });
  if (!rows.length) return false;
  jar.set(SESSION_COOKIE, token, cookieOptions(expiresAt));
  return true;
}
export function publicUser(user: FolioUser) {
  const personal = { ...DEFAULT_PERSONAL, ...user.personal };
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    provider: user.provider,
    weeklyGoal: user.weeklyGoal,
    personal,
    greetingName: personalAddress(user.name, personal),
    onboardingCompleted: Boolean(user.onboardingCompletedAt),
    // The actual email_verified_at value only. Never inferred from the sign-in provider.
    emailVerified: Boolean(user.emailVerifiedAt),
    guideDismissed: Boolean(user.guideDismissedAt),
    hasPassword: Boolean(user.passwordHash),
  };
}
const WORKSPACE_DESTINATION = /^\/(overview|projects|tasks|ideas|calendar|ai|settings)(\/|\?|#|$)/;
export function safeDestination(value: unknown): string {
  if (typeof value !== "string" || value.length > 500 || /[\\\u0000-\u0020]/.test(value) || !WORKSPACE_DESTINATION.test(value)) return "/overview";
  return value;
}
export function signedInDestination(user: FolioUser, next: unknown = "/overview"): string {
  const destination = safeDestination(next);
  return user.onboardingCompletedAt ? destination : `/onboarding?next=${encodeURIComponent(destination)}`;
}
export function requiresOnboarding(user: FolioUser): boolean { return !user.onboardingCompletedAt; }

// Shared database-backed limits work across serverless instances. The key contains no raw IP/email.
export async function allowAuthAttempt(request: Request, purpose = "auth", subject = "") {
  // Account-specific limits do not depend on a potentially spoofable client IP.
  return allowRate(subject ? `${purpose}:account:${subject.toLowerCase()}` : `${purpose}:${clientIp(request)}:`, 20);
}

/** Counts one use of `name` and says whether it is still within `max` per window. */
export async function allowRate(name: string, max: number, windowMs = 15 * 60_000) {
  await ensureSchema();
  const key = hashToken(name);
  const resetAt = new Date(Date.now() + windowMs);
  const [row] = await db.insert(authRateLimits).values({ key, count: 1, resetAt })
    .onConflictDoUpdate({ target: authRateLimits.key, set: {
      count: sql`case when ${authRateLimits.resetAt} < now() then 1 else ${authRateLimits.count} + 1 end`,
      resetAt: sql`case when ${authRateLimits.resetAt} < now() then ${resetAt} else ${authRateLimits.resetAt} end`,
    } }).returning({ count: authRateLimits.count });
  // Expired counters are useless; clear them out now and then so the table stays small.
  if (Math.random() < 0.01) await db.delete(authRateLimits).where(sql`${authRateLimits.resetAt} < now() - interval '1 day'`).catch(() => {});
  return row.count <= max;
}

/** A line in the server log for security-relevant events. Never passwords, tokens or full addresses. */
export function securityLog(event: string, request: Request, account = "") {
  console.warn(`[folio:security] ${event} ip=${hashToken(clientIp(request)).slice(0, 12)}${account ? ` account=${hashToken(account.toLowerCase()).slice(0, 12)}` : ""}`);
}
