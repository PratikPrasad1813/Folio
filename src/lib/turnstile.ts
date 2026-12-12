/**
 * Cloudflare Turnstile: a free, privacy-friendly "are you a person?" check for the sign-up form.
 *
 * It is OFF until you add both keys (see .env.example), so a fresh copy of Folio works without
 * a Cloudflare account. With the keys set, creating an account by email needs a passed check.
 * Verification happens here on the server; the page alone can never skip it.
 */

export const CAPTCHA_REQUIRED_MESSAGE = "Please complete the quick check to show you’re a person, then try again.";
export const CAPTCHA_FAILED_MESSAGE = "We couldn’t confirm that check. Please try it again.";

export function turnstileConfig(): { secret: string; siteKey: string } | null {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  const siteKey = (process.env.TURNSTILE_SITE_KEY || process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY)?.trim();
  return secret && siteKey ? { secret, siteKey } : null;
}

/** The public site key for the page, or "" when the check is off. Safe to send to the browser. */
export function turnstileSiteKey(): string {
  return turnstileConfig()?.siteKey ?? "";
}

/** True when the token is a real, unused pass for this site. Fails closed if Cloudflare cannot be reached. */
export async function verifyTurnstile(token: unknown, ip: string): Promise<boolean> {
  const config = turnstileConfig();
  if (!config) return true;
  if (typeof token !== "string" || token.length < 10 || token.length > 4096) return false;
  try {
    const form = new URLSearchParams({ secret: config.secret, response: token });
    if (ip && ip !== "unknown") form.set("remoteip", ip);
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form,
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return false;
    const result = (await response.json()) as { success?: boolean };
    return result.success === true;
  } catch {
    return false;
  }
}
