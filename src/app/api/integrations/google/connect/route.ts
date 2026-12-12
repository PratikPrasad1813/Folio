import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { ensureSchema } from "@/db/migrate";
import { authRateLimits } from "@/db/schema";
import { currentUser, sameOrigin } from "@/lib/auth";
import { READ_SCOPES, WRITE_SCOPES, appOrigin, authorizationUrl, googleConfig, newVerifier, redirectUri } from "@/lib/google";
import { signState, verifyState } from "@/lib/crypto";

export const dynamic = "force-dynamic";

const COOKIE = "folio_google_oauth";

/** A one-time desktop link may be used once: the first visit claims its nonce. */
async function claimOnce(nonce: string): Promise<boolean> {
  await ensureSchema();
  const key = `google-connect-link:${nonce}`;
  const claimed = await db.insert(authRateLimits).values({ key, count: 1, resetAt: new Date(Date.now() + 15 * 60_000) })
    .onConflictDoNothing()
    .returning({ key: authRateLimits.key });
  return claimed.length === 1;
}

/** Plain "return to Folio" page for a browser that has no Folio session (the desktop flow). Only a fixed code travels in the address. */
function finished(request: Request, code: "expired_link" | "used_link") {
  const target = new URL("/google-connected", appOrigin(request));
  target.searchParams.set("status", "error");
  target.searchParams.set("code", code);
  return NextResponse.redirect(target);
}

/** Begins Google's consent screen: remembers who started it in a signed cookie and returns Google's address. */
async function beginConsent(request: Request, opts: { write: boolean; upgrade: boolean; handoffUserId: string | null }) {
  const config = googleConfig();
  const state = crypto.randomUUID();
  const verifier = newVerifier();
  const requested = opts.write ? WRITE_SCOPES : READ_SCOPES;
  const signed = signState({
    state, verifier, write: opts.write, upgrade: opts.upgrade, scopes: requested, ts: Date.now(),
    // The desktop flow has no Folio cookie in this browser, so the signed state remembers who started it.
    ...(opts.handoffUserId ? { handoff: true, uid: opts.handoffUserId } : {}),
  });
  const jar = await cookies();
  jar.set(COOKIE, signed, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 600 });
  return authorizationUrl({
    clientId: config.clientId,
    redirect: redirectUri(request),
    scopes: requested,
    state,
    verifier,
    upgrade: opts.upgrade,
  });
}

function notConfigured(request: Request) {
  return NextResponse.json({
    error: "Google Calendar isn’t configured on this server yet.",
    hint: "Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, then add this redirect URI in Google Cloud Console → Credentials.",
    redirectUri: redirectUri(request),
  }, { status: 503 });
}

/**
 * Starts the OAuth consent flow. This is always a *separate* authorization from
 * sign-in: Folio requests read-only calendar access first, and only asks for
 * event write access when the user explicitly opts in (`?write=1`).
 *
 * Two ways in:
 *  - Web: the signed-in browser. Everyone first sees the "before you go to
 *    Google" page (`/calendar?connect=google`), whose button comes back here
 *    with `ack=1`. A request without it is sent to that page.
 *  - Desktop: the app asks for a one-time link (`POST …/connect-link`, Bearer
 *    sign-in) and opens it in the system browser, which has no Folio session.
 *    The link (`?handoff=`) is signed and expires after 10 minutes. Opening it
 *    only shows a page naming the Folio account that Google Calendar would be
 *    connected to; the person has to confirm there (POST below), so a link sent
 *    by somebody else cannot quietly attach their calendar to someone else's account.
 */
export async function GET(request: Request) {
  if (!googleConfig().configured) return notConfigured(request);

  const url = new URL(request.url);
  const handoffToken = url.searchParams.get("handoff");
  const write = url.searchParams.get("write") === "1";
  const upgrade = url.searchParams.get("upgrade") === "1";

  if (handoffToken) {
    const payload = verifyState(handoffToken);
    if (!payload || payload.purpose !== "google-connect" || typeof payload.uid !== "string" || typeof payload.nonce !== "string") {
      return finished(request, "expired_link");
    }
    const confirm = new URL("/google-confirm", appOrigin(request));
    confirm.searchParams.set("handoff", handoffToken);
    return NextResponse.redirect(confirm);
  }

  const origin = appOrigin(request);
  // Bare read: never wrap cookies()/headers() in try…catch (see currentUser).
  const signedIn = Boolean(await currentUser());
  if (!signedIn) return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent("/calendar")}`, origin));
  if (url.searchParams.get("ack") !== "1") {
    const notice = new URL("/calendar", origin);
    notice.searchParams.set("connect", "google");
    if (write) notice.searchParams.set("write", "1");
    if (upgrade) notice.searchParams.set("upgrade", "1");
    return NextResponse.redirect(notice);
  }
  return NextResponse.redirect(await beginConsent(request, { write, upgrade, handoffUserId: null }));
}

/** The person's own "yes" on the confirmation page. Same-origin only; the link is used up here. */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "This request could not be verified." }, { status: 403 });
  if (!googleConfig().configured) return notConfigured(request);
  const body = (await request.json().catch(() => null)) as { handoff?: unknown } | null;
  const payload = typeof body?.handoff === "string" ? verifyState(body.handoff) : null;
  const nonce = typeof payload?.nonce === "string" ? payload.nonce : "";
  if (!payload || payload.purpose !== "google-connect" || typeof payload.uid !== "string" || !nonce) {
    return NextResponse.json({ error: "This connection link has expired. Start again from the Folio app.", code: "expired_link" }, { status: 410 });
  }
  if (!(await claimOnce(nonce))) {
    return NextResponse.json({ error: "This connection link was already used. Start again from the Folio app.", code: "used_link" }, { status: 410 });
  }
  const url = await beginConsent(request, { write: payload.write === true, upgrade: payload.upgrade === true, handoffUserId: payload.uid });
  return NextResponse.json({ url }, { headers: { "Cache-Control": "no-store" } });
}
