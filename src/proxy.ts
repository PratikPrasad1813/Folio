import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { bearerToken, isAllowedDesktopOrigin, sameOrigin } from "@/lib/request-origin";

/** Desktop sign-in calls: no cookie is read or set, and they come from the app's own origin. */
const DESKTOP_SIGN_IN = /^\/api\/auth\/desktop\/(login|register|exchange|poll)\/?$/;

/**
 * One gate in front of every API route: a request that can change something must
 * come from Folio's own pages, or prove who it is with a token. Routes keep their
 * own checks too; this one also covers any route that forgets.
 */
function blockedApiRequest(request: NextRequest) {
  if (["GET", "HEAD", "OPTIONS"].includes(request.method)) return false;
  if (bearerToken(request.headers.get("authorization"))) return false;
  // The reminder scheduler authenticates with its secret header; the route checks it.
  if (request.headers.get("x-folio-cron-secret") && request.nextUrl.pathname === "/api/notifications/process") return false;
  if (DESKTOP_SIGN_IN.test(request.nextUrl.pathname)) {
    const origin = request.headers.get("origin");
    if (origin && isAllowedDesktopOrigin(origin)) return false;
  }
  return !sameOrigin(request);
}

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (pathname.startsWith("/api/")) {
    if (blockedApiRequest(request)) {
      return NextResponse.json(
        { error: "Folio blocked that request because it did not come from the Folio app. Please reload the page and try again." },
        { status: 403 },
      );
    }
    return NextResponse.next();
  }
  // Remember the page that was asked for, so signing in can bring the person back to it.
  const headers = new Headers(request.headers);
  headers.set("x-folio-destination", `${pathname}${search}`);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
