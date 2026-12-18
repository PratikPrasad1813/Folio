/**
 * Which requests a local user's app answers by itself. Kept apart from the router so the fetch bridge can decide
 * quickly, without loading the AI code, whether a request is one of them.
 */
export function isLocalApiPath(pathname: string): boolean {
  if (!pathname.startsWith("/api/")) return false;
  // Signing in to an account from local mode has to reach Folio's server.
  if (pathname.startsWith("/api/auth/desktop/") || pathname.startsWith("/api/auth/oauth/")) return false;
  return true;
}
