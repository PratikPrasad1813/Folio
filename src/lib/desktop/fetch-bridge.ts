"use client";

/**
 * Desktop fetch bridge — the missing transport layer for the static shell.
 *
 * ROOT CAUSE THIS FIXES (the "A little pause" crash on every view except
 * /overview): the static export has no Next.js server, yet dozens of
 * workspace components call `fetch("/api/...")` with a RELATIVE URL. Inside
 * the Tauri shell that resolves against `http://tauri.localhost` — the asset
 * protocol happily answers with the 404/HTML fallback and HTTP 200, so the
 * caller parses `{}`, renders `undefined.length` and the route crashes into
 * the app-wide error boundary.
 *
 * THE CONTRACT (installed once, at module scope, before any effect runs):
 *   - Relative `/api/...` requests are rewritten to the deployed Folio API
 *     (`desktopApiUrl`) — the same origin every desktop endpoint already
 *     expects cross-origin.
 *   - The desktop's Bearer token is attached automatically, so cloud routes
 *     that accept it authenticate without any component changes.
 *   - Absolute URLs, fonts, and other static assets pass through untouched.
 *   - For a "Folio local user" (no account) the app's own /api requests are
 *     answered on this computer instead (see local-api/router.ts), and nothing
 *     is sent to Folio's server.
 *   - On the web runtime this module does nothing at all.
 *
 * Token plumbing lives in auth-store (`setDesktopFetchAuthToken`) so the
 * header follows sign-in / boot / sign-out without a fetch-site-wide
 * refactor.
 */

import { desktopApiBase, desktopApiUrl } from "@/lib/desktop/api-base";
import { isLocalApiPath } from "@/lib/desktop/local-api/paths";
import { mayBeAnswered } from "@/lib/desktop/local-api/ondevice-paths";
import { isLocalMode, LOCAL_SESSION_TOKEN } from "@/lib/desktop/local-mode";
import { isDesktopRuntime } from "@/lib/desktop/runtime";

let authToken: string | null = null;

/** Called by auth-store whenever the local session is read, saved or cleared. */
export function setDesktopFetchAuthToken(token: string | null): void {
  authToken = token;
}

const BRIDGE_FLAG = "__folioFetchBridgeInstalled";
/** Only a stand-in so a request can be built; it is never sent anywhere. */
const LOCAL_ORIGIN = "http://folio.local";

/** The path (with its query) of a request meant for Folio's own API, or null for anything else. */
function appApiPath(rawUrl: string): string | null {
  if (!/^[a-z][a-z0-9+.-]*:|^\/\//i.test(rawUrl)) return rawUrl.startsWith("/api/") ? rawUrl : null;
  try {
    const url = new URL(rawUrl);
    const base = desktopApiBase();
    const mine = url.origin === window.location.origin || (base !== "" && url.origin === base);
    return mine && url.pathname.startsWith("/api/") ? `${url.pathname}${url.search}` : null;
  } catch {
    return null;
  }
}

/** Answers an /api request on this computer. The AI code is loaded only now, the first time it is needed. */
async function answerOnThisComputer(path: string, input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const source = typeof input === "object" && !(input instanceof URL) ? input : null;
  const method = (init?.method ?? source?.method ?? "GET").toUpperCase();
  const headers = new Headers(init?.headers ?? source?.headers);
  const signal = init?.signal ?? source?.signal ?? undefined;
  let body: BodyInit | null | undefined = init?.body;
  if (body === undefined && source && method !== "GET" && method !== "HEAD") body = await source.clone().text();
  const request = new Request(`${LOCAL_ORIGIN}${path}`, {
    method,
    headers,
    signal,
    ...(method === "GET" || method === "HEAD" || body === undefined || body === null ? {} : { body }),
  });
  const { handleLocalApi } = await import("@/lib/desktop/local-api/router");
  return handleLocalApi(request);
}

/** The few AI requests that Folio AI on this computer answers for an account. Null means "send it to Folio as usual". */
async function answerForAccountUser(path: string, input: RequestInfo | URL, init: RequestInit | undefined, forward: () => Promise<Response>): Promise<Response | null> {
  const source = typeof input === "object" && !(input instanceof URL) ? input : null;
  const method = (init?.method ?? source?.method ?? "GET").toUpperCase();
  // The request is only built (and a large body only read) when Folio AI on this computer is switched on.
  const makeRequest = async (): Promise<Request> => {
    const headers = new Headers(init?.headers ?? source?.headers);
    let body: BodyInit | null | undefined = init?.body;
    if (body === undefined && source && method !== "GET" && method !== "HEAD") body = await source.clone().text();
    return new Request(`${LOCAL_ORIGIN}${path}`, {
      method,
      headers,
      signal: init?.signal ?? source?.signal ?? undefined,
      ...(method === "GET" || method === "HEAD" || body === undefined || body === null ? {} : { body }),
    });
  };
  const { answerForAccount } = await import("@/lib/desktop/local-api/ondevice-overlay");
  return answerForAccount(path, method, makeRequest, forward);
}

export function installDesktopFetchBridge(): void {
  if (typeof window === "undefined" || !isDesktopRuntime()) return;
  const marker = window as typeof window & { [BRIDGE_FLAG]?: boolean };
  if (marker[BRIDGE_FLAG]) return;
  marker[BRIDGE_FLAG] = true;

  const originalFetch = window.fetch.bind(window);

  window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    // A local user's /api requests never leave this computer.
    if (isLocalMode()) {
      const rawLocal = typeof input === "string" || input instanceof URL ? String(input) : input.url;
      const path = appApiPath(rawLocal);
      if (path && isLocalApiPath(path.split(/[?#]/)[0])) return answerOnThisComputer(path, input, init);
    }

    // Only RELATIVE /api paths are redirected. Anything absolute (the sync
    // engine, OAuth endpoints, avatars) or a plain asset (fonts, icons) is
    // forwarded untouched.
    const rawUrl =
      typeof input === "string" || input instanceof URL ? String(input) : input.url;
    const isRelative = !/^[a-z][a-z0-9+.-]*:|^\/\//i.test(rawUrl);
    if (!isRelative || !rawUrl.startsWith("/api/")) {
      return originalFetch(input, init);
    }

    const target = desktopApiUrl(rawUrl);
    const headers = new Headers(
      init?.headers ?? (typeof input === "object" && !(input instanceof URL) ? input.headers : undefined),
    );
    // The stand-in token of a local user is never sent to a server.
    if (authToken && authToken !== LOCAL_SESSION_TOKEN) headers.set("Authorization", `Bearer ${authToken}`);

    const forward = (): Promise<Response> => {
      if (typeof input === "object" && !(input instanceof URL)) {
        // Preserve method/body/flags of a Request input, retarget its URL.
        return originalFetch(new Request(target, input), { ...init, headers });
      }
      return originalFetch(target, { ...init, headers });
    };

    // Someone signed in to an account who has switched on Folio AI on this computer: the AI reply is written here.
    if (mayBeAnswered(rawUrl)) {
      return answerForAccountUser(rawUrl, input, init, forward).then(answer => answer ?? forward());
    }
    return forward();
  };
}
