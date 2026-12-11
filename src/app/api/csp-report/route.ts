import type { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Receives Content-Security-Policy violation reports from the report-only
 * header shipped in next.config.ts.
 *
 * The report body may echo page URLs (including query strings), so nothing in
 * it is logged or stored — the endpoint exists only so browsers have a target
 * for `report-uri` while the policy is being tuned. Promote report-only
 * directives to the enforcing header only after real traffic shows zero
 * violations here.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.text();
    // Deliberately discard: reports can contain URLs with user-entered search
    // terms. Keeping the endpoint silent avoids writing personal data to logs.
    void body;
  } catch {
    // A malformed report must never surface an error page.
  }
  return new Response(null, { status: 204 });
}
