import { desktopCorsPreflight, withDesktopCors } from "@/lib/sync-auth";
import { aiError, aiJson, parseSmallJson, requireAIUser } from "@/lib/folio-ai/http";
import { AIRequestError } from "@/lib/folio-ai/errors";
import { allowKeyAction } from "@/lib/folio-ai/key-store";
import { deleteSearchKey, getSearchKeyStatus, saveSearchKey } from "@/lib/folio-ai/search-key-store";
import { checkSearchKey, cleanSearchKey, isSearchProviderId, searchKeyProblem } from "@/lib/folio-ai/web-search";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * The person's own web-search key (Tavily or Brave), which lets Folio AI look things up on the web.
 * It is sealed on the server like an AI key and never sent back: every answer carries only the
 * provider and the last four characters. Saving a key first tries it with one real search.
 */

async function handleGET(request: Request) {
  try {
    const user = await requireAIUser(request);
    return aiJson(await getSearchKeyStatus(user.id));
  } catch (error) {
    return aiError(error);
  }
}

async function handlePUT(request: Request) {
  try {
    const user = await requireAIUser(request);
    if (!await allowKeyAction(user.id, "search-save", 10)) {
      throw new AIRequestError("That is a lot of tries in a short time. Wait a minute and try again.", 429, "too_many_requests");
    }
    const body = await parseSmallJson(request, 2_048);
    if (!isSearchProviderId(body.provider)) throw new AIRequestError("Choose Tavily or Brave Search first.", 400, "invalid_provider");
    const apiKey = cleanSearchKey(body.apiKey);
    const problem = searchKeyProblem(body.provider, apiKey);
    if (problem) throw new AIRequestError(problem, 400, "invalid_search_key");
    await checkSearchKey({ provider: body.provider, apiKey }, request.signal);
    await saveSearchKey(user.id, body.provider, apiKey);
    return aiJson(await getSearchKeyStatus(user.id));
  } catch (error) {
    return aiError(error);
  }
}

async function handleDELETE(request: Request) {
  try {
    const user = await requireAIUser(request);
    await deleteSearchKey(user.id);
    return aiJson(await getSearchKeyStatus(user.id));
  } catch (error) {
    return aiError(error);
  }
}

/* Desktop app access: Bearer sign-in plus CORS (see src/lib/sync-auth.ts). */
export const GET = withDesktopCors(handleGET);
export const PUT = withDesktopCors(handlePUT);
export const DELETE = withDesktopCors(handleDELETE);
export function OPTIONS(request: Request): Response { return desktopCorsPreflight(request); }
