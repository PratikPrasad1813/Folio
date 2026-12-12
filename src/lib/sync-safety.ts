/**
 * Small, dependency-free rules the sync routes share. They live in their own
 * file so they can be unit-tested without a database.
 */

/** A device whose clock is ahead may stamp edits at most this far into the future. */
export const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;

/**
 * Edits carry the editing device's clock. A device whose clock is a day ahead
 * would otherwise "win" every later Last-Write-Wins comparison and silently
 * discard correct edits from other devices. The server therefore never accepts
 * a timestamp further than a few minutes in the future.
 */
export function clampSyncTimestamp(incoming: Date, now: Date = new Date()): Date {
  const latest = now.getTime() + MAX_FUTURE_SKEW_MS;
  return incoming.getTime() > latest ? new Date(latest) : incoming;
}

/** Raised for a mutation that can never succeed (for example, a missing payload). */
export class PermanentSyncError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PermanentSyncError";
  }
}

/**
 * The five-character PostgreSQL error code (SQLSTATE) of a failure. Drizzle
 * wraps driver errors, so the code may sit on `cause`.
 */
export function sqlState(error: unknown): string | null {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current && typeof current === "object"; depth += 1) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)) return code;
    current = (current as { cause?: unknown }).cause;
  }
  return null;
}

/**
 * True only for failures that retrying can never fix: a malformed value
 * (class 22) or a broken constraint such as a missing parent row (class 23).
 * Everything else — deadlocks, lock or statement timeouts, dropped
 * connections, a database restart — is temporary: the server must answer with
 * an error so the desktop keeps the edit and sends it again, instead of being
 * told "rejected" and deleting the edit.
 */
export function isPermanentSyncFailure(error: unknown): boolean {
  if (error instanceof PermanentSyncError) return true;
  const state = sqlState(error);
  return state !== null && (state.startsWith("22") || state.startsWith("23"));
}

/** How many rows of one kind a single pull answer may carry. */
export const SYNC_PULL_PAGE_SIZE = 2000;

/**
 * When a pull answer was cut short, the next request must start just before
 * the last row that was delivered (one millisecond earlier, so rows sharing
 * that exact moment are not skipped; repeats are harmless).
 */
export function continuationCursor(lastRowTime: Date): string {
  return new Date(lastRowTime.getTime() - 1).toISOString();
}

/**
 * The cursor a finished pull hands back. It is slightly in the past so a row
 * whose transaction was still open when the pull ran (stamped before the
 * pull, committed after it) is delivered on the next pull instead of missed.
 */
export const PULL_COMMIT_WINDOW_MS = 15_000;

export function finishedCursor(now: Date = new Date()): string {
  return new Date(now.getTime() - PULL_COMMIT_WINDOW_MS).toISOString();
}
