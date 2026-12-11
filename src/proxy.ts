import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const SESSION_COOKIE = "folio_session";

/**
 * Fast-path redirect for signed-out visitors. It only checks cookie PRESENCE —
 * real validation (signature, expiry, user lookup) happens on the server in
 * `src/lib/auth.ts` for every page and API route, so a forged cookie still
 * goes nowhere. This middleware exists so anonymous traffic never renders a
 * private shell before redirecting.
 *
 * V3.0 note: the previous matcher protected `/workspace`, a path this app does
 * not have (the workspace lives at /overview, /projects, /tasks, …), so it
 * never fired.
 */
const PROTECTED_PREFIXES = [
  "/overview",
  "/projects",
  "/tasks",
  "/ideas",
  "/calendar",
  "/ai",
  "/settings",
  "/preferences",
  "/onboarding",
  "/notifications",
];

export function proxy(request: NextRequest) {
  const session = request.cookies.get(SESSION_COOKIE)?.value;
  const { pathname } = request.nextUrl;

  if (!session && PROTECTED_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))) {
    // Keep where the visitor was headed (login re-opens it after sign-in and
    // can explain why a demo attempt bounced back to the sign-in screen).
    const destination = `${pathname}${request.nextUrl.search}`;
    return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent(destination)}`, request.url));
  }

  return NextResponse.next();
}

export const config = {
  // `_next/hmr` (and the webpack variant) must never reach this middleware: it
  // runs on the WebSocket upgrade, cannot be handled by a Response, and
  // answering it breaks the dev server's hot-reload handshake — which made the
  // dev server fall back to full page reloads, detaching elements mid-click.
  matcher: ["/((?!api|_next/static|_next/image|_next/hmr|_next/webpack-hmr|favicon.ico).*)"],
};
