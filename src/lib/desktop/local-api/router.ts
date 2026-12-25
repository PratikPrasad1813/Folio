/**
 * The on-device API.
 *
 * When Folio is used as a "Folio local user", every request the app would send to Folio's server for its own pages
 * (/api/...) is answered here instead, from the data on this computer. The app's screens do not know the difference.
 * The only network traffic left is the call to the AI provider the person chose (see device.ts).
 */
import { AIRequestError } from "@/lib/folio-ai/errors";
import { legacyUsage } from "@/lib/folio-ai/legacy-usage";
import { readLocalUser } from "@/lib/desktop/local-user";
import { handleActions } from "@/lib/desktop/local-api/actions";
import { handleGenerate } from "@/lib/desktop/local-api/ai-reply";
import { generateStatus, keyStatus, listModels, providerFrom, removeKey, saveKey, testKey } from "@/lib/desktop/local-api/ai-keys";
import { preferencesAnswer, savePreferences } from "@/lib/desktop/local-api/ai-preferences";
import * as chat from "@/lib/desktop/local-api/chat";
import * as misc from "@/lib/desktop/local-api/misc";
import { readProfile, updateProfile } from "@/lib/desktop/local-api/profile";
import { removeSearchKey, saveSearchKey, searchKeyStatus } from "@/lib/desktop/local-api/search-key";
import { failure, ok, problem, readBody } from "@/lib/desktop/local-api/respond";
import { handleLocalCalendar } from "@/lib/desktop/local-api/calendar";

type Handler = (ctx: { request: Request; url: URL; userId: string; params: string[] }) => Promise<Response> | Response;
interface Route { method: string; pattern: RegExp; handle: Handler }

const route = (method: string, pattern: RegExp, handle: Handler): Route => ({ method, pattern, handle });

const ROUTES: Route[] = [
  /* AI keys */
  route("GET", /^\/api\/ai\/keys$/, async () => ok(await keyStatus())),
  route("PUT", /^\/api\/ai\/keys$/, async ({ request }) => {
    const body = await readBody(request, 4_096);
    const provider = providerFrom(body.provider, "Choose a provider first.");
    if (body.apiKey !== undefined && typeof body.apiKey !== "string") throw new AIRequestError("Paste your API key first.", 400, "invalid_api_key");
    if (body.model !== undefined && typeof body.model !== "string") throw new AIRequestError("That model name is not valid.", 400, "invalid_model");
    await saveKey({ provider, apiKey: body.apiKey as string | undefined, model: body.model as string | undefined, makeActive: body.makeActive !== false });
    return ok(await keyStatus());
  }),
  route("DELETE", /^\/api\/ai\/keys$/, async ({ url }) => {
    await removeKey(providerFrom(url.searchParams.get("provider"), "Choose which provider’s key to remove."));
    return ok(await keyStatus());
  }),
  route("POST", /^\/api\/ai\/keys\/models$/, async ({ request }) => ok(await listModels(await readBody(request, 4_096)))),
  route("POST", /^\/api\/ai\/keys\/test$/, async ({ request }) => ok(await testKey(await readBody(request, 4_096)))),

  /* The web-search key kept on this computer */
  route("GET", /^\/api\/ai\/search-key$/, async () => ok(await searchKeyStatus())),
  route("PUT", /^\/api\/ai\/search-key$/, async ({ request }) => {
    await saveSearchKey(await readBody(request, 2_048));
    return ok(await searchKeyStatus());
  }),
  route("DELETE", /^\/api\/ai\/search-key$/, async () => {
    await removeSearchKey();
    return ok(await searchKeyStatus());
  }),

  /* Writing replies and carrying out plans */
  route("GET", /^\/api\/ai\/generate$/, async () => ok(await generateStatus())),
  route("POST", /^\/api\/ai\/generate$/, ({ request, userId }) => handleGenerate(request, userId)),
  route("POST", /^\/api\/ai\/actions$/, ({ request }) => handleActions(request)),
  route("GET", /^\/api\/ai\/usage$/, () => ok({ usage: legacyUsage() })),

  /* Assistant settings */
  route("GET", /^\/api\/ai\/preferences$/, async () => ok(await preferencesAnswer())),
  route("PATCH", /^\/api\/ai\/preferences$/, async ({ request }) => ok(await savePreferences(await readBody(request, 2_048)))),

  /* Chats */
  route("GET", /^\/api\/ai\/conversations$/, ({ userId }) => chat.listConversations(userId)),
  route("POST", /^\/api\/ai\/conversations$/, ({ request, userId }) => chat.createConversation(request, userId)),
  route("GET", /^\/api\/ai\/conversations\/([^/]+)$/, ({ url, userId, params }) => chat.openConversation(url, userId, params[0])),
  route("PATCH", /^\/api\/ai\/conversations\/([^/]+)$/, ({ request, userId, params }) => chat.renameConversation(request, userId, params[0])),
  route("DELETE", /^\/api\/ai\/conversations\/([^/]+)$/, ({ userId, params }) => chat.deleteConversation(userId, params[0])),
  route("POST", /^\/api\/ai\/conversations\/([^/]+)\/branch$/, ({ userId, params }) => chat.branchConversation(userId, params[0])),
  route("POST", /^\/api\/ai\/conversations\/([^/]+)\/messages$/, ({ request, userId, params }) => chat.saveMessages(request, userId, params[0])),
  route("GET", /^\/api\/ai\/tasks$/, ({ url, userId }) => chat.listTasks(url, userId)),
  route("POST", /^\/api\/ai\/tasks$/, ({ request, userId }) => chat.createTask(request, userId)),
  route("GET", /^\/api\/ai\/tasks\/([^/]+)$/, ({ userId, params }) => chat.readTask(userId, params[0])),
  route("PATCH", /^\/api\/ai\/tasks\/([^/]+)$/, ({ request, userId, params }) => chat.updateTask(request, userId, params[0])),

  /* Workspace, profile and the rest */
  route("GET", /^\/api\/workspace$/, ({ url }) => misc.workspace(url)),
  route("GET", /^\/api\/profile$/, async () => ok(await readProfile())),
  route("PATCH", /^\/api\/profile$/, async ({ request }) => ok(await updateProfile(await readBody(request, 8_192)))),
  route("GET", /^\/api\/filters$/, ({ url }) => misc.listFilters(url)),
  route("POST", /^\/api\/filters$/, ({ request }) => misc.createFilter(request)),
  route("DELETE", /^\/api\/filters$/, ({ url }) => misc.deleteFilter(url)),
  route("DELETE", /^\/api\/account$/, () => misc.deleteEverything()),
];

export async function handleLocalApi(request: Request): Promise<Response> {
  try {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    const method = request.method.toUpperCase();

    const user = await readLocalUser();
    if (!user) return problem("Choose how to use Folio first.", 401, "unauthorized");

    for (const entry of ROUTES) {
      if (entry.method !== method) continue;
      const match = entry.pattern.exec(path);
      if (match) return await entry.handle({ request, url, userId: user.id, params: match.slice(1).map(decodeURIComponent) });
    }

    const notifications = /^\/api\/notifications(\/[^/]*)?(\/[^/]*)?$/.exec(path);
    if (notifications) return await misc.notifications(method, path.slice("/api/notifications".length));
    const google = /^\/api\/integrations\/google(\/.*)?$/.exec(path);
    if (google) return await handleLocalCalendar(method, google[1] ?? "", url, request);

    return problem("This is not available for local users. It needs a Folio account.", 404, "needs_account");
  } catch (error) {
    return failure(error);
  }
}
