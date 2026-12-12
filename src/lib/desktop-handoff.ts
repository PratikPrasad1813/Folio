/**
 * Browser-to-desktop sign-in (Google and GitHub). Shared by the server and the app.
 *
 * The app makes a random SECRET and opens the browser with only its fingerprint
 * (the flow id). After the provider confirms the person, the browser asks them to
 * approve, showing a short code that must match the one in the app. Only then can
 * the app collect its sign-in, and only by presenting the secret. So a link sent by
 * somebody else cannot sign anyone's account into the sender's computer without
 * that person approving a code they have never seen.
 */
export const FLOW_ID = /^[a-f0-9]{48}$/;
export const FLOW_SECRET = /^[a-f0-9]{64}$/;
export const DESKTOP_FLOW_VERSION = "2";

export const OUTDATED_DESKTOP_MESSAGE =
  "This copy of Folio Desktop is out of date. Update it to version 3.0 or newer to sign in with Google or GitHub. Email sign-in still works.";

export async function flowIdFromSecret(secret: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("").slice(0, 48);
}

/** The code a person compares between the app and the browser, e.g. "9F3A-C21B". */
export function matchCode(flowId: string): string {
  return `${flowId.slice(0, 4)}-${flowId.slice(4, 8)}`.toUpperCase();
}

export const pendingHandoff = (flowId: string) => `desktop:pending:${flowId}`;
export const approvedHandoff = (flowId: string) => `desktop:approved:${flowId}`;
