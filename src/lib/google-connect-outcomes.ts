/**
 * What each Google Calendar connection result says. Only a fixed code ever
 * travels in an address, so nobody can craft a link that shows their own wording.
 */
export const GOOGLE_CONNECT_MESSAGES: Record<string, string> = {
  cancelled: "You cancelled on Google’s screen, so nothing was connected.",
  missing_code: "Google didn’t return an authorization code. Please try again.",
  state_mismatch: "That connection request expired or didn’t come from Folio. Please try again.",
  exchange_failed: "Google Calendar couldn’t be connected. Please try again in a moment.",
  not_configured: "Google Calendar isn’t set up on this Folio server yet.",
  expired_link: "That connection link expired. Start again from the Folio app.",
  demo_account: "Google Calendar can be connected once you create a free Folio account. The demo workspace is only for looking around.",
  used_link: "That connection link was already used. Start again from the Folio app.",
};

export function googleConnectMessage(code: string | null | undefined): string {
  return (code && GOOGLE_CONNECT_MESSAGES[code]) || "Google Calendar wasn’t connected.";
}
