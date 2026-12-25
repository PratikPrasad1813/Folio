"use client";

/**
 * Offline-resilient desktop session (the `local_auth` layer).
 *
 * THE CONTRACT (root cause #2 of the offline crashes):
 *
 *   - The signed-in user profile (`id`, `name`, `email`, …) and the Bearer
 *     token are persisted in the `local_auth` table of `folio.db` (SQLite).
 *     SQLite was chosen over localStorage because it is atomic with the
 *     workspace mirror, survives browser-storage clears and cannot be read
 *     by other windows of the app.
 *
 *   - When the desktop app boots, `resolveDesktopBootSession()` ONLY reads
 *     that row. It NEVER pings `/api/auth/session` over the network. If a
 *     cached session exists the user is immediately treated as
 *     authenticated and `/overview` renders — in airplane mode, with Wi-Fi
 *     off, after the token's cloud session was revoked, always.
 *
 *   - The app is NEVER redirected to `/login` while offline. The sign-in
 *     screen only appears when (a) no cached session exists at all, or
 *     (b) the sync engine reports the token expired while ONLINE, or
 *     (c) the user explicitly clicks "Sign out" (which clears local_auth,
 *     wipes the local mirror and stops the sync engine).
 *
 *   - Local data is never destroyed by an auth hiccup: a 401 from the
 *     background engine is surfaced as a subtle "sign in again" prompt
 *     while every offline capability keeps working.
 */

import { useEffect, useState } from "react";
import type { User } from "@/lib/types";
import { isDesktopRuntime } from "@/lib/desktop/runtime";
import { desktopApiUrl } from "@/lib/desktop/api-base";
import { DESKTOP_FLOW_VERSION, flowIdFromSecret, matchCode } from "@/lib/desktop-handoff";
import { setDesktopFetchAuthToken } from "@/lib/desktop/fetch-bridge";
import { LOCAL_SESSION_EXPIRES, LOCAL_SESSION_TOKEN, setLocalMode } from "@/lib/desktop/local-mode";
import { ensureLocalUser, readLocalUser } from "@/lib/desktop/local-user";
import {
  clearLocalAuth,
  initLocalDb,
  readLocalAuth,
  setCachedProfile,
  wipeLocalDatabase,
  writeLocalAuth,
} from "@/lib/desktop/local-db";

/* ------------------------------------------------------------------ */
/* types                                                               */
/* ------------------------------------------------------------------ */

export interface DesktopSession {
  user: User;
  token: string;
  /** ISO timestamp — the cloud-side expiry of `token`. */
  expiresAt: string;
}

export type DesktopSessionStatus =
  | { state: "boot" }
  | { state: "authenticated"; session: DesktopSession }
  | { state: "signin"; reason: "fresh" | "signed-out" | "expired" };

export const DESKTOP_SESSION_EVENT = "folio:desktop-session";

/** A session is expired only when its token's own expiry has passed. */
export function isDesktopSessionExpired(session: DesktopSession): boolean {
  const expiresAt = Date.parse(session.expiresAt);
  return Number.isFinite(expiresAt) ? Date.now() >= expiresAt : false;
}

/* ------------------------------------------------------------------ */
/* network error classification (silent offline handling)              */
/* ------------------------------------------------------------------ */

/**
 * True for the fetch failures caused by no connectivity ("TypeError:
 * Failed to fetch", DNS failures, aborted requests). These are EXPECTED
 * in an offline-capable app: callers swallow them silently and park the
 * UI in its offline state instead of raising errors or unhandled
 * promise rejections.
 */
export function isNetworkError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error.name === "AbortError" || error.name === "TimeoutError") return true;
  // fetch() rejects with TypeError on network failure in every engine.
  if (error.name === "TypeError") return true;
  return /failed to fetch|networkerror|network error|load failed|err_name_not_resolved|err_internet_disconnected|err_connection_refused/i.test(error.message);
}

/* ------------------------------------------------------------------ */
/* session persistence                                                 */
/* ------------------------------------------------------------------ */

/** Read the persisted session. Returns null when signed out or corrupted. */
export async function getDesktopSession(): Promise<DesktopSession | null> {
  if (typeof window === "undefined" || !isDesktopRuntime()) return null;
  try {
    await initLocalDb();
    const row = await readLocalAuth();
    if (!row) {
      setDesktopFetchAuthToken(null);
      setLocalMode(false);
      return null;
    }
    const parsed: unknown = JSON.parse(row.user_json);
    // A row that cannot be read is "unknown", not "signed out": the local-user switch is left exactly as it
    // was, so a damaged row can never make the app start sending a local user's requests to a server.
    if (!parsed || typeof parsed !== "object" || typeof (parsed as User).id !== "string") {
      setDesktopFetchAuthToken(null);
      return null;
    }
    let user = parsed as User;
    if (!user.id || typeof row.token !== "string" || !row.token) {
      setDesktopFetchAuthToken(null);
      return null;
    }
    // A local user has no account: the app answers its own requests on this computer and sends nothing to a server.
    const local = row.token === LOCAL_SESSION_TOKEN;
    setLocalMode(local);
    // Keep the fetch bridge's Bearer header in lockstep with the stored
    // session (boot, re-reads by the sync engine, token refreshes).
    setDesktopFetchAuthToken(local ? null : row.token);
    if (local) {
      // The saved session can be older than the profile (a name or a welcome answer changed since). The profile
      // on this computer is the one that is current, and it says whether the welcome questions were answered.
      const current = await readLocalUser().catch(() => null);
      if (current && current.id === user.id) user = current;
    }
    return { user, token: row.token, expiresAt: row.expires_at };
  } catch {
    // A corrupt auth row, or a database that is busy for a moment, must never brick the shell: treat it as
    // signed out. The local-user switch is NOT touched here. Turning it off on a read error would let the next
    // request of a local user (a chat message, an AI key) leave this computer for a Folio server.
    setDesktopFetchAuthToken(null);
    return null;
  }
}

/**
 * The boot-time resolution. Reads SQLite only — by design there is NO
 * network call here (see the module contract). `expired` is still returned
 * as a session: the workspace renders locally and the engine surfaces the
 * expired token as a prompt once it sees a live 401.
 */
export async function resolveDesktopBootSession(): Promise<DesktopSession | null> {
  return getDesktopSession();
}

/**
 * Persist a session (sign-in, token refresh, handoff exchange).
 *
 * Account switch: when the incoming user differs from the previously
 * stored one, the whole local mirror + outbox of the old account is wiped
 * BEFORE the new profile is cached — two accounts' rows must never mix.
 */
export async function saveDesktopSession(session: DesktopSession): Promise<void> {
  await initLocalDb();
  const previous = await readLocalAuth();
  if (previous && previous.user_id && previous.user_id !== session.user.id) {
    await wipeLocalDatabase();
  }
  await writeLocalAuth({
    user_id: session.user.id,
    user_json: JSON.stringify(session.user),
    token: session.token,
    expires_at: session.expiresAt,
    updated_at: new Date().toISOString(),
  });
  // The account is saved, so from here on this is an account and not a local user. The switch moves only now:
  // if anything above failed, a local user stays a local user instead of being left half-way between the two.
  setLocalMode(false);
  // Seed/refresh the workspace profile snapshot so the very first render
  // after sign-in already has a user (the sync engine's first pull fills
  // the collections).
  await setCachedProfile(session.user);
  emitSessionChange({ state: "authenticated", session });
}

/* ------------------------------------------------------------------ */
/* sign-in transports                                                  */
/* ------------------------------------------------------------------ */

interface DesktopLoginResponse {
  user?: User;
  token?: string;
  expiresAt?: string;
  error?: string;
}

/** Parse and validate a desktop auth endpoint response into a session. */
function parseSessionPayload(body: DesktopLoginResponse): DesktopSession {
  if (!body.user || typeof body.user.id !== "string") throw new Error(body.error || "The sign-in response was incomplete.");
  if (!body.token || typeof body.token !== "string") throw new Error(body.error || "The sign-in response was missing its token.");
  if (!body.expiresAt || Number.isNaN(Date.parse(body.expiresAt))) throw new Error(body.error || "The sign-in response was missing its expiry.");
  return { user: body.user, token: body.token, expiresAt: body.expiresAt };
}

/** Email + password sign-in against the deployed API (cross-origin, CORS-enabled). */
export async function desktopSignInWithPassword(email: string, password: string): Promise<DesktopSession> {
  const response = await fetch(desktopApiUrl("/api/auth/desktop/login"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "omit",
    body: JSON.stringify({ email, password }),
  });
  const body = (await response.json().catch(() => ({}))) as DesktopLoginResponse;
  if (!response.ok) throw new Error(body.error || "That email and password don’t match. Try again.");
  const session = parseSessionPayload(body);
  await saveDesktopSession(session);
  return session;
}

/** Name + email + password registration against the deployed API (cross-origin, CORS-enabled). */
export async function desktopSignUpWithPassword(name: string, email: string, password: string): Promise<DesktopSession> {
  const response = await fetch(desktopApiUrl("/api/auth/desktop/register"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "omit",
    body: JSON.stringify({ name, email, password }),
  });
  const body = (await response.json().catch(() => ({}))) as DesktopLoginResponse;
  if (!response.ok) throw new Error(body.error || "Could not create your account. Try again.");
  const session = parseSessionPayload(body);
  await saveDesktopSession(session);
  return session;
}

/* ---- Google and GitHub: finish in the browser, collect here (see lib/desktop-handoff) ---- */

const PENDING_KEY = "folio.desktop.signin-secret";
const PENDING_MS = 10 * 60_000;

/** The secret of the sign-in this app started, if it is still fresh. Survives a restart of the app. */
function pendingSecret(): string | null {
  try {
    const saved = JSON.parse(window.localStorage.getItem(PENDING_KEY) ?? "null") as { secret?: string; at?: number } | null;
    return saved?.secret && saved.at && Date.now() - saved.at < PENDING_MS ? saved.secret : null;
  } catch {
    return null;
  }
}

export function forgetDesktopSignIn(): void {
  try { window.localStorage.removeItem(PENDING_KEY); } catch { /* private storage */ }
}

/**
 * Opens the system browser for Google or GitHub. Returns the short code the
 * person compares with the one the browser shows, and the secret to collect with.
 */
export async function openDesktopOAuth(provider: "google" | "github"): Promise<{ code: string; secret: string }> {
  const secret = Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const flowId = await flowIdFromSecret(secret);
  window.localStorage.setItem(PENDING_KEY, JSON.stringify({ secret, at: Date.now() }));
  const target = `${desktopApiUrl(`/api/auth/oauth/${provider}`)}?desktop=1&v=${DESKTOP_FLOW_VERSION}&flow=${flowId}`;
  const { openUrl } = await import("@tauri-apps/plugin-opener");
  await openUrl(target);
  return { code: matchCode(flowId), secret };
}

/**
 * Finishes the sign-in from a `folio://auth?code=` link. Returns null for a link
 * this app never asked for: it is ignored rather than allowed to change accounts.
 */
export async function desktopExchangeHandoffCode(code: string): Promise<DesktopSession | null> {
  const secret = pendingSecret();
  if (!secret) return null;
  const response = await fetch(desktopApiUrl("/api/auth/desktop/exchange"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "omit",
    body: JSON.stringify({ code, secret }),
  });
  const body = (await response.json().catch(() => ({}))) as DesktopLoginResponse;
  if (!response.ok) {
    // The background check may have collected this same sign-in a moment earlier.
    if (!pendingSecret()) return null;
    throw new Error(body.error || "This sign-in link expired or was already used.");
  }
  const session = parseSessionPayload(body);
  forgetDesktopSignIn();
  await saveDesktopSession(session);
  return session;
}

/** Asks whether the sign-in was approved in the browser yet. Signs in and returns the session when it was. */
export async function desktopPollOAuth(secret: string): Promise<DesktopSession | null> {
  try {
    const response = await fetch(desktopApiUrl("/api/auth/desktop/poll"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "omit",
      body: JSON.stringify({ secret }),
    });
    if (!response.ok) return null;
    const body = (await response.json().catch(() => ({}))) as DesktopLoginResponse & { ready?: boolean };
    if (!body.ready) return null;
    const session = parseSessionPayload(body);
    forgetDesktopSignIn();
    await saveDesktopSession(session);
    return session;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* sign-out                                                            */
/* ------------------------------------------------------------------ */

/**
 * Starts (or resumes) "Folio local user": no account, everything kept on this computer.
 * The name is only used for greetings. Nothing is sent anywhere.
 */
export async function startLocalSession(name: string): Promise<DesktopSession> {
  await initLocalDb();
  // An abandoned browser sign-in must not be able to finish later and swap this local session for an account.
  forgetDesktopSignIn();
  const user = await ensureLocalUser(name);
  setLocalMode(true);
  setDesktopFetchAuthToken(null);
  await writeLocalAuth({
    user_id: user.id,
    user_json: JSON.stringify(user),
    token: LOCAL_SESSION_TOKEN,
    expires_at: LOCAL_SESSION_EXPIRES,
    updated_at: new Date().toISOString(),
  });
  const session: DesktopSession = { user, token: LOCAL_SESSION_TOKEN, expiresAt: LOCAL_SESSION_EXPIRES };
  emitSessionChange({ state: "authenticated", session });
  return session;
}

/**
 * Brings a local user's saved session up to date with their profile (after the welcome questions, say) and tells the
 * app. Unlike saving an account session, this never leaves local mode.
 */
export async function refreshLocalSession(): Promise<DesktopSession | null> {
  const session = await getDesktopSession();
  if (!session || !isLocalSession(session)) return session;
  await writeLocalAuth({
    user_id: session.user.id,
    user_json: JSON.stringify(session.user),
    token: session.token,
    expires_at: session.expiresAt,
    updated_at: new Date().toISOString(),
  });
  emitSessionChange({ state: "authenticated", session });
  return session;
}

/** True when the stored session is a local user's. */
export function isLocalSession(session: DesktopSession | null | undefined): boolean {
  return session?.token === LOCAL_SESSION_TOKEN;
}

/**
 * Leaves local mode (to sign in to an account, or just to stop). Nothing is deleted: the person's work stays on
 * this computer, and choosing "Folio local user" again opens it.
 */
export async function leaveLocalMode(): Promise<void> {
  try {
    await clearLocalAuth();
  } catch {
    // The row may already be gone.
  }
  setLocalMode(false);
  setDesktopFetchAuthToken(null);
  emitSessionChange({ state: "signin", reason: "signed-out" });
}

/**
 * Explicit sign-out (the ONLY path that ever clears the session):
 *   1. best-effort revoke the token in the cloud (silent when offline),
 *   2. clear local_auth,
 *   3. wipe the local mirror + outbox (never leak into the next account),
 *   4. notify the background sync engine (it stops itself),
 *   5. tell the UI to show the sign-in screen.
 */
export async function desktopSignOut(): Promise<void> {
  const session = await getDesktopSession().catch(() => null);
  // A local user has no account to sign out of, and their work stays on this computer.
  if (isLocalSession(session)) {
    await leaveLocalMode();
    return;
  }
  if (session) {
    try {
      await fetch(desktopApiUrl("/api/auth/desktop/token"), {
        method: "DELETE",
        headers: { Authorization: `Bearer ${session.token}` },
        credentials: "omit",
      });
    } catch {
      // Offline revoke: the token expires server-side anyway; signing out
      // must never depend on connectivity.
    }
  }
  try {
    await clearLocalAuth();
  } catch {
    // The row may already be gone; proceed with the mirror wipe regardless.
  }
  setDesktopFetchAuthToken(null);
  try {
    await wipeLocalDatabase();
  } catch {
    // A locked database cannot keep the user signed in either; local_auth
    // was already cleared so the next boot lands on the sign-in screen.
  }
  // The background sync engine listens for this event and stops itself
  // (auth-store must not import sync-engine: the engine imports the store).
  emitSessionChange({ state: "signin", reason: "signed-out" });
}

/* ------------------------------------------------------------------ */
/* change notification (gate + workspace re-render)                    */
/* ------------------------------------------------------------------ */

type SessionListener = (status: Exclude<DesktopSessionStatus, { state: "boot" }>) => void;
const listeners = new Set<SessionListener>();

function emitSessionChange(status: Exclude<DesktopSessionStatus, { state: "boot" }>): void {
  for (const listener of listeners) {
    try {
      listener(status);
    } catch {
      // A broken listener must never break the session flow.
    }
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(DESKTOP_SESSION_EVENT, { detail: status }));
  }
}

export function subscribeDesktopSession(listener: SessionListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Hydration-safe session hook for the desktop gate.
 *
 * The first render (server AND hydration) is always `{ state: "boot" }`;
 * the real status is resolved inside an effect, so SSR markup and the
 * hydration pass are byte-identical — no mismatch, no Tauri access during
 * render.
 */
export function useDesktopSession(): DesktopSessionStatus {
  const [status, setStatus] = useState<DesktopSessionStatus>({ state: "boot" });

  useEffect(() => {
    if (!isDesktopRuntime()) return;
    let cancelled = false;

    void (async () => {
      const session = await resolveDesktopBootSession();
      if (cancelled) return;
      setStatus(
        session
          ? { state: "authenticated", session }
          : { state: "signin", reason: "fresh" },
      );
    })().catch(() => {
      if (!cancelled) setStatus({ state: "signin", reason: "fresh" });
    });

    const unsubscribe = subscribeDesktopSession((next) => {
      if (!cancelled) setStatus(next);
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  return status;
}
