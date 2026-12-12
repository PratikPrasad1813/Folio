/** Tiny, dependency-free helpers that recognise a demo-workspace account (see demo-workspace.ts). */
export const DEMO_PROVIDER = "demo";
export const DEMO_LIFETIME_MS = 24 * 60 * 60 * 1000;
/** Demo accounts are recognised by BOTH the provider and this address shape, so no real account is ever treated as one. */
export const DEMO_EMAIL_PATTERN = "demo-%@example.invalid";

export const isDemoUser = (user: { provider: string; email: string }) =>
  user.provider === DEMO_PROVIDER && /^demo-[0-9a-f]+@example\.invalid$/.test(user.email);
