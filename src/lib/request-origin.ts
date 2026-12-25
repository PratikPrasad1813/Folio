/**
 * Where did a request come from? Pure helpers with no database or framework
 * imports, so the API routes and the request proxy (src/proxy.ts) share one rule.
 */

/** The token from `Authorization: Bearer <token>`, or null. */
export function bearerToken(header: string | null | undefined): string | null {
  if (!header) return null;
  const match = /^Bearer\s+([A-Za-z0-9_-]+)$/i.exec(header.trim());
  return match ? match[1] : null;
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

/**
 * The address to put in emails (password reset, verification). In production it
 * is only ever the configured address: a link built from the request's Host
 * header could be pointed at someone else's website by whoever sent the request.
 */
export function emailOrigin(request: Request): string | null {
  const configured = process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL;
  if (configured) return new URL(configured).origin;
  return process.env.NODE_ENV === "production" ? null : requestOrigin(request);
}

const READ_ONLY = new Set(["GET", "HEAD", "OPTIONS"]);

/** True when a request that carries the session cookie was made by Folio's own pages. */
export function sameOrigin(request: Request) {
  // The desktop app signs in with an `Authorization: Bearer` token instead of
  // a cookie, and its pages live on another origin (tauri.localhost), so the
  // browser marks its requests "cross-site". That is safe to allow: a request
  // that carries a Bearer token is authenticated by the token alone
  // (`currentUser` never falls back to cookies when one is present), and a
  // web page on another site cannot add an Authorization header without the
  // server's explicit CORS approval, which only the Folio desktop origins get.
  if (bearerToken(request.headers.get("authorization"))) return true;
  const site = request.headers.get("sec-fetch-site");
  if (site === "cross-site") return false;
  const origin = request.headers.get("origin");
  // Browsers send Origin with every request that can change something. Without
  // it, only reads pass, unless the browser itself vouches for the request.
  if (!origin) return READ_ONLY.has(request.method) || site === "same-origin";
  try {
    const originUrl = new URL(origin);
    const reqUrl = new URL(request.url);
    const reqOrigin = requestOrigin(request);
    const configuredUrl = reqOrigin ? new URL(reqOrigin) : null;
    if (originUrl.origin === reqOrigin) return true;
    if (originUrl.host === reqUrl.host) return true;
    if (originUrl.host === request.headers.get("host")) return true;
    return Boolean(
      configuredUrl &&
      ["localhost", "127.0.0.1"].includes(originUrl.hostname) &&
      ["localhost", "127.0.0.1"].includes(configuredUrl.hostname) &&
      originUrl.port === configuredUrl.port,
    );
  } catch {
    return false;
  }
}

/** What `sameOrigin` and the sign-in look at. */
const PROVENANCE_HEADERS = ["cookie", "authorization", "origin", "host", "sec-fetch-site", "x-forwarded-host", "x-forwarded-proto"] as const;

/**
 * For one API route calling another inside the same request: the headers that say who is asking and where the request
 * came from, so the second route's checks give the same answer as the first one's.
 */
export function forwardedSignIn(request: Request): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const name of PROVENANCE_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers[name] = value;
  }
  return headers;
}

/** Origins the desktop app (and local development) calls the API from. */
const DESKTOP_ORIGINS: RegExp[] = [
  /^tauri:\/\/localhost$/i, // Tauri v2 custom protocol (macOS, Linux)
  /^https?:\/\/tauri\.localhost$/i, // Tauri v2 on WebView2 (Windows)
  /^https?:\/\/localhost(:\d+)?$/i, // local development (next dev)
  /^https?:\/\/127\.0\.0\.1(:\d+)?$/i, // local development (next dev, alt host)
];

export function isAllowedDesktopOrigin(origin: string): boolean {
  return DESKTOP_ORIGINS.some((pattern) => pattern.test(origin));
}

/**
 * The visitor's address for rate limiting. Only values written by the hosting
 * platform's own proxy are trusted: anything the visitor can type themselves
 * would let them reset their own limit with every request.
 *  - Vercel overwrites `x-real-ip` / `x-forwarded-for` itself.
 *  - Elsewhere, each proxy appends to `x-forwarded-for`, so the entry added by
 *    your own outermost proxy counts from the END of the list
 *    (FOLIO_TRUSTED_PROXY_HOPS, default 1).
 */
export function clientIp(request: Request): string {
  const forwarded = (request.headers.get("x-forwarded-for") ?? "").split(",").map((part) => part.trim()).filter(Boolean);
  if (process.env.VERCEL === "1") return request.headers.get("x-real-ip")?.trim() || forwarded[0] || "unknown";
  const hops = Math.max(1, Number.parseInt(process.env.FOLIO_TRUSTED_PROXY_HOPS ?? "", 10) || 1);
  return forwarded[forwarded.length - hops] || forwarded[0] || "unknown";
}
