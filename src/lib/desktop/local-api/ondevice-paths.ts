/**
 * Which requests Folio AI on this computer may answer for a signed-in account. Kept apart from the overlay itself so the
 * fetch bridge can decide without loading any AI code.
 */
const TOUCHED = /^\/api\/ai\/(generate|search-key|keys(?:\/models)?)$/;

export function mayBeAnswered(path: string): boolean {
  return TOUCHED.test(path.split(/[?#]/)[0]);
}
