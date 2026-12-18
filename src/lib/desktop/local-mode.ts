/**
 * "Folio local user": the desktop app used without an account. Everything is kept
 * on this computer, and nothing is sent to Folio's server.
 *
 * This is the switch the rest of the app reads. It is set while the app starts
 * (see getDesktopSession in auth-store.ts) and is always off on the website.
 */
let local = false;

export function isLocalMode(): boolean {
  return local;
}

export function setLocalMode(value: boolean): void {
  local = value;
}

/**
 * What a local user's session holds where an account's sign-in token would be. It opens
 * nothing: no server ever sees it, and the app never sends it anywhere.
 */
export const LOCAL_SESSION_TOKEN = "folio-local-user";
/** A local user is never signed out by time. */
export const LOCAL_SESSION_EXPIRES = "9999-12-31T00:00:00.000Z";
/** The `provider` of a local user's profile. */
export const LOCAL_PROVIDER = "local";
