/**
 * Small helpers the on-device API uses to build answers that look exactly like the ones Folio's server sends,
 * so the screens cannot tell the difference.
 */
import { AIRequestError } from "@/lib/folio-ai/errors";
import { SearchInputError } from "@/lib/search-types";

export function ok(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export function problem(message: string, status: number, code?: string): Response {
  return ok(code ? { error: message, code } : { error: message }, status);
}

/** Any error becomes a plain-English answer. Only errors Folio wrote itself are shown as they are. */
export function failure(error: unknown): Response {
  if (error instanceof AIRequestError) return problem(error.message, error.status, error.code);
  if (error instanceof SearchInputError) return problem(error.message, error.status);
  return problem("Folio AI ran into a problem on this computer. Your work is safe — please try again in a moment.", 500);
}

/** The JSON body of a request, or a plain-English error when it is missing or too large. */
export async function readBody(request: Request, maxBytes = 2_000_000): Promise<Record<string, unknown>> {
  const raw = await request.text();
  if (raw.length > maxBytes) throw new AIRequestError("The request is too large.", 413, "payload_too_large");
  if (!raw.trim()) return {};
  try {
    const body: unknown = JSON.parse(raw);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("object");
    return body as Record<string, unknown>;
  } catch {
    throw new AIRequestError("Please send valid JSON.", 400, "invalid_json");
  }
}

export function notForLocalUsers(): Response {
  return problem("This is not available for local users. It needs a Folio account.", 404, "needs_account");
}
