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
 * Extracts the session token from an `Authorization: Bearer <token>` header
 * (the desktop sync/Bearer transport), or null when the header is absent or
 * malformed. Shared by the web session resolver and the sync endpoints so
 * both transports validate tokens identically.
 */
export function bearerToken(header: string | null | undefined): string | null {
  if (!header) return null;
  const match = /^Bearer\s+([A-Za-z0-9_-]+)$/i.exec(header.trim());
  return match ? match[1] : null;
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
async function cookieOptions(expires: Date) {
  const h = await headers();
  const origin = h.get("origin") ?? "";
  const proto = (h.get("x-forwarded-proto") ?? "").split(",")[0].trim().toLowerCase();
  const host = (h.get("host") ?? "").toLowerCase();
  const loopback = host.startsWith("localhost") || host.startsWith("127.0.0.1") || host.startsWith("[::1]");
  // Secure whenever the browser reached us over HTTPS — including HTTPS
  // terminated by a preview/reverse proxy in front of a dev server (the
  // Origin / x-forwarded-proto headers carry that fact). Plain-HTTP loopback
  // keeps working for local development and for `next start` on localhost.
  const secure = origin.startsWith("https://") || proto === "https" || (process.env.NODE_ENV === "production" && !loopback);
  return {
    httpOnly: true,
    secure,
    sameSite: "lax" as const,
    path: "/",
    expires,
    // CHIPS (Partitioned): lets the session cookie live inside cross-site
    // embeds — e.g. the live-preview iframe — where third-party cookies are
    // blocked outright. Requires Secure, so it is only set on HTTPS requests;
    // unsupported browsers simply ignore the attribute.
    ...(secure ? { partitioned: true } : {}),
  };
}
export async function createSession(userId: string) {
  await destroySession(); // Never reuse a previous provider's browser session.
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_MS);
  await db.insert(sessions).values({ userId, tokenHash: hashToken(token), expiresAt });
  (await cookies()).set(SESSION_COOKIE, token, await cookieOptions(expiresAt));
}
export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token && /^[a-f0-9]{64}$/.test(token)) await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
  jar.set(SESSION_COOKIE, "", { ...(await cookieOptions(new Date(0))), maxAge: 0 });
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
  jar.set(SESSION_COOKIE, token, await cookieOptions(expiresAt));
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
export function requestOrigin(request: Request) {
  const configured = process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL;
  if (configured) return new URL(configured).origin;
  const url = new URL(request.url);
  const host = request.headers.get("host");
  const protocol = request.headers.get("x-forwarded-proto") === "https" ? "https:" : url.protocol;
  if (host && /^[a-zA-Z0-9.\-\[\]:]+$/.test(host)) return new URL(`${protocol}//${host}`).origin;
  return url.origin;
}
export function sameOrigin(request: Request) {
  // The desktop app signs in with an `Authorization: Bearer` token instead of
  // a cookie, and its pages live on another origin (tauri.localhost), so the
  // browser marks its requests "cross-site". That is safe to allow: a request
  // that carries a Bearer token is authenticated by the token alone
  // (`currentUser` never falls back to cookies when one is present), and a
  // web page on another site cannot add an Authorization header without the
  // server's explicit CORS approval, which only the Folio desktop origins get.
  if (bearerToken(request.headers.get("authorization"))) return true;
  // Safe methods change nothing, so they carry no CSRF risk (and browsers do
  // not attach Origin to them).
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return true;
  const secFetchSite = request.headers.get("sec-fetch-site");
  if (secFetchSite === "cross-site") return false;
  const origin = request.headers.get("origin");
  if (origin && origin !== "null") {
    try {
      const originUrl = new URL(origin);
      const reqUrl = new URL(request.url);
      const reqOrigin = requestOrigin(request);
      const configuredUrl = reqOrigin ? new URL(reqOrigin) : null;
      if (originUrl.origin === reqOrigin) return true;
      if (originUrl.host === reqUrl.host) return true;
      if (originUrl.host === request.headers.get("host")) return true;
      if (
        configuredUrl &&
        ["localhost", "127.0.0.1"].includes(originUrl.hostname) &&
        ["localhost", "127.0.0.1"].includes(configuredUrl.hostname) &&
        originUrl.port === configuredUrl.port
      ) {
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }
  // No Origin header. Modern browsers attach sec-fetch-site to every request,
  // so trust it when present: only same-origin/same-site pages may mutate.
  if (secFetchSite) return secFetchSite === "same-origin" || secFetchSite === "same-site";
  // Neither header: a non-browser client (cron, curl, operator scripts). Those
  // never carry the browser session cookie. A request that DOES present the
  // folio_session cookie with no browser metadata at all is exactly the
  // ancient-browser CSRF shape this guard exists for — refuse it. (V3.0: state
  // changes from scripts must send an explicit `Origin` header, as
  // scripts/test-search-browser.mjs and test-auth-local.mjs already do.)
  return !/(^|;\s*)folio_session=/.test(request.headers.get("cookie") ?? "");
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
export async function allowAuthAttempt(
  request: Request,
  purpose = "auth",
  subject = "",
  options: { cap?: number; windowMinutes?: number } = {},
) {
  await ensureSchema();
  const cap = options.cap ?? 20;
  const windowMinutes = options.windowMinutes ?? 15;
  const ip = request.headers.get("x-nf-client-connection-ip") || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  // Account-specific limits do not depend on a potentially spoofable client IP.
  const key = hashToken(subject ? `${purpose}:account:${subject.toLowerCase()}` : `${purpose}:${ip}:`);
  const resetAt = new Date(Date.now() + windowMinutes * 60_000);
  const [row] = await db.insert(authRateLimits).values({ key, count: 1, resetAt })
    .onConflictDoUpdate({ target: authRateLimits.key, set: {
      count: sql`case when ${authRateLimits.resetAt} < now() then 1 else ${authRateLimits.count} + 1 end`,
      resetAt: sql`case when ${authRateLimits.resetAt} < now() then ${resetAt} else ${authRateLimits.resetAt} end`,
    } }).returning({ count: authRateLimits.count });
  return row.count <= cap;
}
