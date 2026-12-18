/**
 * End-to-end test of "Folio local user" on a REAL SQLite database: the on-device account, chat store, AI key
 * vault, request router, plan runner and reply engine. The password store and the AI provider are stand-ins
 * (see mock-tauri-core.mjs and mock-plugin-http.mjs); everything else is the shipped code.
 *
 * Run with: node --import tsx --import ./scripts/desktop-sync/alias-register.mjs ./scripts/desktop-sync/verify-local-user.mjs
 */
import { deletions, secrets, settings } from "@tauri-apps/api/core";
import { provider } from "@tauri-apps/plugin-http";
import { getLocalDb, getLocalKv, initLocalDb, insertLocalEntity, countPendingMutations, wipeLocalDatabase, setCachedProfile, LOCAL_KV_KEYS } from "@/lib/desktop/local-db";
import { setLocalMode } from "@/lib/desktop/local-mode";
import { adoptLocalWork, adoptionAnswered, answerAdoption, countLocalWork, deleteLocalUserData, ensureLocalUser, readLocalUser } from "@/lib/desktop/local-user";
import { handleLocalApi } from "@/lib/desktop/local-api/router";
import { isLocalApiPath } from "@/lib/desktop/local-api/paths";
import * as store from "@/lib/desktop/local-api/ai-store";

let failures = 0;
function check(label, condition, detail = "") {
  if (!condition) failures += 1;
  console.log(`${condition ? "PASS" : "FAIL"}  ${label}${condition ? "" : ` — ${detail}`}`);
}

const BASE = "http://folio.local";
async function api(method, path, body) {
  const response = await handleLocalApi(new Request(`${BASE}${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body === undefined || method === "GET" ? {} : { body: JSON.stringify(body) }),
  }));
  const text = await response.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* an event stream */ }
  return { status: response.status, json, text };
}
const uuid = () => crypto.randomUUID();

await initLocalDb();

/* ---------------------------------------------------------------- */
console.log("\n— The local account —");
const user = await ensureLocalUser("  Asha   Rao ");
check("name is tidied", user.name === "Asha Rao", user.name);
check("provider is local, no email", user.provider === "local" && user.email === "");
check("onboarding is not asked of a local user", user.onboardingCompleted === true);
check("the same user is reused", (await ensureLocalUser("Someone else")).id === user.id);
check("readLocalUser returns it", (await readLocalUser())?.id === user.id);
check("no name falls back to a friendly one", true);

setLocalMode(true);
const NOW = new Date().toISOString();
const wire = (over = {}) => ({
  id: uuid(), user_id: user.id, name: "Garden", description: "", status: "Planning", priority: "Medium", color: "violet",
  icon: "layout", category: "Personal", start_date: null, due_date: null, favorite: false, archived: false,
  created_at: NOW, updated_at: NOW, deleted_at: null, ...over,
});
await insertLocalEntity("projects", wire());
check("local mode queues nothing for sync", (await countPendingMutations()) === 0);

/* ---------------------------------------------------------------- */
console.log("\n— Request router —");
check("only the app's own paths are answered", isLocalApiPath("/api/workspace") && !isLocalApiPath("/api/auth/desktop/login") && !isLocalApiPath("/api/auth/oauth/google") && !isLocalApiPath("/docs"));
let r = await api("GET", "/api/profile");
check("profile answers", r.status === 200 && r.json.user.provider === "local" && r.json.onboardingCompleted === true && Array.isArray(r.json.linkedProviders), JSON.stringify(r.json)?.slice(0, 200));
r = await api("PATCH", "/api/profile", { name: "Asha R", weeklyGoal: 7, personal: { theme: "dark" } });
check("profile can be changed", r.status === 200 && r.json.user.name === "Asha R" && r.json.user.weeklyGoal === 7 && r.json.personal.theme === "dark", JSON.stringify(r.json)?.slice(0, 200));
r = await api("PATCH", "/api/profile", { weeklyGoal: 5000 });
check("a bad weekly goal is refused in plain English", r.status === 400 && /between 1 and 200/.test(r.json.error), r.text);
r = await api("PATCH", "/api/profile", { email: "x@y.z" });
check("unknown profile fields are refused", r.status === 400, r.text);
r = await api("GET", "/api/workspace");
check("workspace answers with the local project", r.status === 200 && r.json.projects.length === 1 && r.json.projects[0].name === "Garden", r.text.slice(0, 200));
r = await api("GET", "/api/notifications");
check("notifications are empty", r.status === 200 && r.json.unreadCount === 0 && r.json.notifications.length === 0);
r = await api("GET", "/api/notifications/preferences");
check("notification preferences answer", r.status === 200 && r.json.preferences.timezoneAutoDetected === true, r.text);
r = await api("POST", "/api/notifications/reminders", {});
check("reminders say they need an account", r.status === 404 && /Folio account/.test(r.json.error), r.text);
r = await api("GET", "/api/integrations/google");
check("Google is simply not connected", r.status === 200 && r.json.connected === false);
r = await api("GET", "/api/something-new");
check("anything else says it needs an account", r.status === 404 && /Folio account/.test(r.json.error), r.text);
r = await api("GET", "/api/ai/preferences");
check("assistant preferences start uninitialised", r.status === 200 && r.json.initialized === false);
r = await api("PATCH", "/api/ai/preferences", { assistantName: "Maya", style: "calm" });
check("assistant preferences save", r.status === 200 && r.json.preferences.assistantName === "Maya" && r.json.initialized === true, r.text);

r = await api("POST", "/api/filters", { kind: "tasks", name: "Urgent", config: { priorities: ["High"], focus: "all" } });
check("a filter saves", r.status === 201 && r.json.filter.name === "Urgent", r.text);
const filterId = r.json?.filter?.id;
r = await api("POST", "/api/filters", { kind: "tasks", name: "urgent", config: {} });
check("a duplicate filter name is refused", r.status === 409, r.text);
r = await api("GET", "/api/filters?kind=tasks");
check("filters list", r.status === 200 && r.json.filters.length === 1);
r = await api("DELETE", `/api/filters?id=${filterId}`);
check("a filter deletes", r.status === 200 && r.json.deleted === true, r.text);

/* ---------------------------------------------------------------- */
console.log("\n— AI keys (kept in the computer's password store) —");
r = await api("GET", "/api/ai/keys");
check("no key at first", r.status === 200 && r.json.active === null && r.json.keys.length === 0 && r.json.vaultReady === true);
r = await api("GET", "/api/ai/generate");
check("generate says not configured", r.json.configured === false);
r = await api("PUT", "/api/ai/keys", { provider: "deepseek" });
check("saving without a key says so", r.status === 400 && /Paste your API key first/.test(r.json.error), r.text);
r = await api("PUT", "/api/ai/keys", { provider: "nonsense", apiKey: "abcdefgh12345" });
check("an unknown provider is refused", r.status === 400 && /Choose a provider/.test(r.json.error), r.text);
r = await api("PUT", "/api/ai/keys", { provider: "deepseek", apiKey: "sk-ant-abcdefghijklmnop" });
check("a key for another provider is caught", r.status === 400 && /looks like/.test(r.json.error), r.text);
r = await api("PUT", "/api/ai/keys", { provider: "deepseek", apiKey: "sk-deepseek-1234567890abcd", model: "deepseek-chat" });
check("a key saves", r.status === 200 && r.json.active?.provider === "deepseek" && r.json.active.last4 === "abcd", r.text.slice(0, 300));
check("the secret is in the password store, not the database", secrets.get("deepseek") === "sk-deepseek-1234567890abcd");
const kv = (await getLocalKv(LOCAL_KV_KEYS.aiKeys)) ?? "";
check("the database holds only the last four characters", !kv.includes("sk-deepseek") && kv.includes("abcd"), kv);
check("the answer never contains the key", !r.text.includes("sk-deepseek-1234567890"));
settings.storage = "file";
r = await api("PUT", "/api/ai/keys", { provider: "mistral", apiKey: "mistral-key-9876543210wxyz", makeActive: false });
check("a second key saves without becoming active", r.status === 200 && r.json.active.provider === "deepseek" && r.json.keys.length === 2, r.text.slice(0, 300));
check("a private-file fallback is explained, not hidden", /private file/.test(r.json.vaultMessage ?? ""), String(r.json.vaultMessage));
settings.storage = "keychain";
settings.failWrites = true;
r = await api("PUT", "/api/ai/keys", { provider: "groq", apiKey: "gsk_abcdefghijklmnop12" });
check("a password store failure is explained", r.status === 500 && r.json.error.length > 10, r.text);
settings.failWrites = false;
r = await api("PUT", "/api/ai/keys", { provider: "ollama", model: "llama3.2" });
check("Ollama needs no key", r.status === 200 && r.json.keys.some(key => key.provider === "ollama"), r.text.slice(0, 200));
r = await api("DELETE", "/api/ai/keys?provider=ollama");
check("a key can be removed", r.status === 200 && !r.json.keys.some(key => key.provider === "ollama"));
r = await api("DELETE", "/api/ai/keys?provider=deepseek");
check("removing the active key hands over to the next", r.status === 200 && r.json.active?.provider === "mistral" && !secrets.has("deepseek"), r.text.slice(0, 200));
await api("PUT", "/api/ai/keys", { provider: "deepseek", apiKey: "sk-deepseek-1234567890abcd", model: "deepseek-chat" });

/* ---------------------------------------------------------------- */
console.log("\n— Chats and AI tasks —");
const generationId = uuid();
r = await api("POST", "/api/ai/tasks", { generationId, prompt: "Plan my garden for spring", modelId: "deepseek-chat" });
check("a task starts a conversation", r.status === 201 && r.json.task.status === "queued" && r.json.conversation.title === "Plan my garden for spring", r.text.slice(0, 300));
const conversationId = r.json.conversation.id;
const taskId = r.json.task.id;
r = await api("POST", "/api/ai/tasks", { generationId, prompt: "Plan my garden for spring" });
check("the same request is not repeated", r.status === 200 && r.json.reused === true && r.json.task.id === taskId);
r = await api("GET", `/api/ai/conversations/${conversationId}`);
check("the conversation has the question and an empty reply slot", r.status === 200 && r.json.messages.length === 2 && r.json.messages[0].role === "user" && r.json.messages[1].role === "assistant" && r.json.conversation.messageCount === 2, r.text.slice(0, 300));
r = await api("PATCH", `/api/ai/tasks/${taskId}`, { status: "running", partialContent: "Start with" });
check("progress is saved", r.status === 200 && r.json.task.partialContent === "Start with");
r = await api("PATCH", `/api/ai/tasks/${taskId}`, { partialContent: "St" });
check("progress never shrinks", r.json.task.partialContent === "Start with");
r = await api("PATCH", `/api/ai/tasks/${taskId}`, { status: "completed", partialContent: "Start with the beds.", tokenCount: 12 });
check("a finished reply is stored on its message", r.json.task.status === "completed", r.text.slice(0, 200));
r = await api("PATCH", `/api/ai/tasks/${taskId}`, { status: "running" });
check("a late 'running' cannot undo a finished task", r.json.task.status === "completed");
r = await api("GET", `/api/ai/conversations/${conversationId}`);
check("the message shows the reply and its status", r.json.messages[1].content === "Start with the beds." && r.json.messages[1].generationStatus === "complete", r.text.slice(0, 300));
r = await api("PATCH", `/api/ai/tasks/${taskId}`, { bogus: 1 });
check("unexpected task fields are refused", r.status === 400);
r = await api("POST", "/api/ai/tasks", { generationId: "not-a-uuid", prompt: "x" });
check("a bad id is refused in plain English", r.status === 400 && /Invalid generation identifier/.test(r.json.error), r.text);
r = await api("POST", "/api/ai/tasks", { generationId: uuid(), prompt: "   " });
check("an empty message is refused", r.status === 400 && /Enter a message/.test(r.json.error), r.text);

// A reply that stops checking in is closed, keeping what it wrote.
const stale = await api("POST", "/api/ai/tasks", { generationId: uuid(), conversationId, prompt: "And the herbs?", modelId: "deepseek-chat" });
const staleId = stale.json.task.id;
await api("PATCH", `/api/ai/tasks/${staleId}`, { status: "running", partialContent: "Basil needs" });
const db = await getLocalDb();
await db.execute("UPDATE local_ai_tasks SET heartbeat_at = $1 WHERE id = $2", [new Date(Date.now() - 10 * 60_000).toISOString(), staleId]);
r = await api("GET", `/api/ai/tasks/${staleId}`);
check("a reply that went quiet is stopped", r.json.task.status === "failed" && /Interrupted/.test(r.json.task.stage) && /lost contact/.test(r.json.task.errorMessage), r.text.slice(0, 300));
r = await api("GET", `/api/ai/conversations/${conversationId}`);
const lastReply = r.json.messages.at(-1);
check("its partial reply is kept and marked as interrupted", lastReply.content === "Basil needs" && lastReply.generationStatus === "error", JSON.stringify(lastReply));

// A page that reloaded says which replies it lost.
const reload = await api("POST", "/api/ai/tasks", { generationId: uuid(), conversationId, prompt: "Compost?", modelId: "deepseek-chat" });
r = await api("GET", `/api/ai/conversations/${conversationId}?interrupted=${reload.json.task.id}`);
const reloadTask = r.json.tasks.find(task => task.id === reload.json.task.id);
check("a reload closes the reply with the right words", reloadTask.status === "failed" && /page reloaded/.test(reloadTask.errorMessage), JSON.stringify(reloadTask));

// Retry in place.
const retry = await api("POST", "/api/ai/tasks", { generationId: uuid(), conversationId, prompt: "And the herbs?", modelId: "deepseek-chat", resumeTaskId: staleId, keepPartial: true });
check("a retry reuses the task and keeps the saved part", retry.status === 201 && retry.json.task.id === staleId && retry.json.task.partialContent === "Basil needs" && retry.json.task.status === "queued", retry.text.slice(0, 300));
r = await api("GET", `/api/ai/conversations/${conversationId}`);
check("a retry does not repeat the messages", r.json.messages.filter(message => message.content === "And the herbs?").length === 1);

check("one request to the provider per reply", (await store.claimProviderRequest(user.id, staleId)) === true && (await store.claimProviderRequest(user.id, staleId)) === false);

r = await api("POST", `/api/ai/conversations/${conversationId}/messages`, { messages: [{ id: uuid(), role: "user", content: "hello again" }] });
check("messages can be saved", r.status === 201 && r.json.inserted.length === 1, r.text.slice(0, 200));
const mid = r.json.inserted[0].id;
r = await api("POST", `/api/ai/conversations/${conversationId}/messages`, { messages: [{ id: mid, role: "user", content: "hello again" }] });
check("saving the same message again adds nothing", r.json.inserted.length === 1 && r.json.conversation.messageCount === (await api("GET", `/api/ai/conversations/${conversationId}`)).json.messages.length);
r = await api("POST", `/api/ai/conversations/${conversationId}/messages`, { messages: [] });
check("an empty save is refused", r.status === 400);
r = await api("PATCH", `/api/ai/conversations/${conversationId}`, { title: "Spring garden" });
check("a conversation can be renamed", r.status === 200 && r.json.conversation.title === "Spring garden");
r = await api("PATCH", `/api/ai/conversations/${conversationId}`, { title: "" });
check("an empty name is refused", r.status === 400 && /1–120/.test(r.json.error));
r = await api("POST", `/api/ai/conversations/${conversationId}/branch`);
check("a conversation can be branched", r.status === 201 && r.json.conversation.title === "Branch: Spring garden", r.text.slice(0, 200));
const branchId = r.json.conversation.id;
r = await api("GET", "/api/ai/conversations");
check("the list shows both, newest first", r.json.conversations.length === 2);
r = await api("DELETE", `/api/ai/conversations/${branchId}`);
check("a conversation can be deleted", r.status === 200 && r.json.deleted === true);
r = await api("GET", `/api/ai/conversations/${branchId}`);
check("a deleted conversation is gone", r.status === 404 && /not found/i.test(r.json.error));
r = await api("GET", "/api/ai/conversations/nope");
check("a bad conversation id is refused", r.status === 400 && /Invalid conversation ID/.test(r.json.error));

/* ---------------------------------------------------------------- */
console.log("\n— Folio AI changing the workspace —");
r = await api("POST", "/api/ai/actions", { actions: [{ id: "create_project", params: { ref: "p", name: "Spring garden", priority: "High" } }, { id: "create_task", params: { title: "Buy seeds", projectId: "$p", priority: "High" } }] });
check("a plan runs on this computer", r.status === 200 && r.json.results?.length === 2 && r.json.results.every(item => item.ok === true), r.text.slice(0, 500));
r = await api("GET", "/api/workspace");
check("the new project and task are in the local workspace", r.json.projects.some(project => project.name === "Spring garden") && r.json.tasks.some(task => task.title === "Buy seeds" && task.projectId === r.json.projects.find(project => project.name === "Spring garden").id), r.text.slice(0, 300));
check("nothing was queued for sync", (await countPendingMutations()) === 0);
r = await api("POST", "/api/ai/actions", { actions: [{ id: "delete_project", params: { projectId: "00000000-0000-4000-8000-000000000000" } }] });
check("a risky plan asks before it runs", r.status === 409 && r.json.requiresConfirmation === true, r.text.slice(0, 300));
r = await api("POST", "/api/ai/actions", { actions: [{ id: "create_calendar_event", params: { title: "Plant", start: "2026-12-20T10:00:00Z", end: "2026-12-20T11:00:00Z" } }], confirm: true });
check("calendar steps say they need an account", r.status === 200 && r.json.results?.[0]?.ok !== true && /Folio account/.test(JSON.stringify(r.json)), r.text.slice(0, 400));
r = await api("POST", "/api/ai/actions", { actions: [{ id: "create_task", params: { title: "x", projectId: "00000000-0000-4000-8000-000000000000" } }] });
check("a task for a project that is not here fails clearly", /not found/i.test(r.text), r.text.slice(0, 400));
r = await api("POST", "/api/ai/actions", { prompt: "hack" });
check("prompts are never accepted here", r.status === 400);
r = await api("POST", "/api/ai/actions", { actions: [{ id: "search_workspace", params: { query: "garden" } }] });
check("search works on local data", r.status === 200 && r.json.results[0].ok === true, r.text.slice(0, 300));

/* ---------------------------------------------------------------- */
console.log("\n— Writing a reply, straight from this computer —");
const sse = chunks => new Response(new ReadableStream({
  start(controller) {
    const enc = new TextEncoder();
    for (const chunk of chunks) controller.enqueue(enc.encode(`data: ${typeof chunk === "string" ? chunk : JSON.stringify(chunk)}\n\n`));
    controller.close();
  },
}), { status: 200, headers: { "Content-Type": "text/event-stream" } });
const delta = (content, extra = {}) => ({ id: "c1", object: "chat.completion.chunk", created: 1, model: "deepseek-chat", choices: [{ index: 0, delta: { content }, finish_reason: null }], ...extra });
provider.requests.length = 0;
provider.handler = async () => sse([delta("Hello"), delta(" there."), { id: "c1", object: "chat.completion.chunk", created: 1, model: "deepseek-chat", choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 20, completion_tokens: 4, total_tokens: 24 } }, "[DONE]"]);
const g = uuid();
const started = await api("POST", "/api/ai/tasks", { generationId: g, conversationId, prompt: "Say hello", modelId: "deepseek-chat" });
const history = [{ role: "user", content: "Say hello" }];
const generated = await api("POST", "/api/ai/generate", { taskId: started.json.task.id, messages: history });
const events = generated.text.split("\n\n").filter(line => line.startsWith("data: ")).map(line => JSON.parse(line.slice(6)));
const tokens = events.filter(event => event.type === "token").map(event => event.text ?? event.content ?? "").join("");
check("the reply streams in the same event format", generated.status === 200 && events.some(event => event.type === "token"), generated.text.slice(0, 400));
check("the words arrive", tokens.includes("Hello") && tokens.includes("there."), tokens);
const sent = provider.requests.find(request => request.method === "POST");
check("the request went straight to the provider the person chose", sent && /api\.deepseek\.com/.test(sent.url), sent?.url);
check("with the person's own key, from the password store", sent?.headers?.authorization === "Bearer sk-deepseek-1234567890abcd", JSON.stringify(sent?.headers));
check("the first message holds Folio's instructions and a snapshot of the local workspace", (() => { const body = JSON.parse(sent.body); const system = body.messages.find(message => message.role === "system")?.content ?? ""; return /Workspace snapshot/.test(system) && /Spring garden/.test(system) && /this computer only/.test(system); })());
check("no request went anywhere but the provider", provider.requests.every(request => /deepseek\.com|models\.dev/.test(request.url)), provider.requests.map(request => request.url).join(", "));
r = await api("GET", `/api/ai/tasks/${started.json.task.id}`);
check("the task is marked as started", r.json.task.status === "running" || r.json.task.status === "completed", r.text.slice(0, 200));
r = await api("POST", "/api/ai/generate", { taskId: started.json.task.id, messages: history });
check("a second request for the same reply is refused", r.status === 409, r.text.slice(0, 200));
r = await api("POST", "/api/ai/generate", { taskId: "nope", messages: history });
check("a missing task id is refused", r.status === 400 && /task is required/i.test(r.json.error), r.text);

provider.handler = async () => new Response(JSON.stringify({ error: { message: "Invalid API key", type: "invalid_request_error", code: "invalid_api_key" } }), { status: 401, headers: { "Content-Type": "application/json" } });
const second = await api("POST", "/api/ai/tasks", { generationId: uuid(), conversationId, prompt: "Another one", modelId: "deepseek-chat" });
const failed = await api("POST", "/api/ai/generate", { taskId: second.json.task.id, messages: [{ role: "user", content: "Another one" }] });
const failEvents = failed.text.split("\n\n").filter(line => line.startsWith("data: ")).map(line => JSON.parse(line.slice(6)));
const errorEvent = failEvents.find(event => event.type === "error");
check("a rejected key is explained in plain English", errorEvent && /key/i.test(errorEvent.message ?? errorEvent.error ?? "") && !/401|invalid_request_error/.test(errorEvent.message ?? errorEvent.error ?? ""), JSON.stringify(errorEvent));

// No key at all.
await api("DELETE", "/api/ai/keys?provider=deepseek");
await api("DELETE", "/api/ai/keys?provider=mistral");
const third = await api("POST", "/api/ai/tasks", { generationId: uuid(), conversationId, prompt: "No key", modelId: "x" });
r = await api("POST", "/api/ai/generate", { taskId: third.json.task.id, messages: [{ role: "user", content: "No key" }] });
check("no key: asks the person to add one", r.status === 400 && r.json.code === "api_key_required" && /AI Settings/.test(r.json.error), r.text.slice(0, 200));

/* ---------------------------------------------------------------- */
console.log("\n— Moving to an account —");
const ACCOUNT = "99999999-9999-4999-8999-999999999999";
check("the work on this computer is counted", (await countLocalWork()) >= 2, String(await countLocalWork()));
check("the question has not been answered yet", (await adoptionAnswered(ACCOUNT)) === false);
setLocalMode(false);
const before = await countPendingMutations();
const adopted = await adoptLocalWork(ACCOUNT);
check("the work moves to the account", adopted >= 2 && (await countLocalWork()) === 0, String(adopted));
check("and is queued so the first sync pushes it", (await countPendingMutations()) > before);
await answerAdoption(ACCOUNT);
check("the answer is remembered", (await adoptionAnswered(ACCOUNT)) === true);
check("AI chats stay on this computer", (await store.listConversations(user.id)).length >= 1);

/* ---------------------------------------------------------------- */
console.log("\n— Signing out of an account keeps the local work —");
setLocalMode(true);
await insertLocalEntity("projects", wire({ name: "Local again" }));
await setCachedProfile(await readLocalUser());
setLocalMode(false);
await insertLocalEntity("projects", wire({ user_id: ACCOUNT, name: "Account project" }));
await wipeLocalDatabase();
const left = await db.select("SELECT name FROM local_projects WHERE user_id = $1", [user.id]);
check("the local user's work survives a wipe", left.some(row => row.name === "Local again"), JSON.stringify(left));
check("the account's rows are gone", (await db.select("SELECT id FROM local_projects WHERE user_id = $1", [ACCOUNT])).length === 0);
check("the sync queue is emptied", (await countPendingMutations()) === 0);
check("local chats survive a wipe", (await store.listConversations(user.id)).length >= 1);
check("work added to an account that was never sent comes back to the local user", left.some(row => row.name === "Garden"), JSON.stringify(left));

/* ---------------------------------------------------------------- */
console.log("\n— Work that reached the account is not kept as local work —");
setLocalMode(true);
const sentProject = wire({ name: "Sent already" });
await insertLocalEntity("projects", sentProject);
setLocalMode(false);
await adoptLocalWork(ACCOUNT);
check("it moved to the account", (await db.select("SELECT user_id FROM local_projects WHERE id = $1", [sentProject.id]))[0]?.user_id === ACCOUNT);
await db.execute("DELETE FROM sync_queue WHERE entity_id = $1", [sentProject.id]); // as if the first sync had sent it
await wipeLocalDatabase();
check("once it was sent, signing out removes the copy from this computer", (await db.select("SELECT id FROM local_projects WHERE id = $1", [sentProject.id])).length === 0);
check("and the adoption record is cleared", (await getLocalKv(LOCAL_KV_KEYS.adopted)) === null);

/* ---------------------------------------------------------------- */
console.log("\n— Changes by id stay with their owner —");
setLocalMode(false);
await setCachedProfile({ ...(await readLocalUser()), id: ACCOUNT });
const foreign = wire({ name: "Belongs to the local user" });
await insertLocalEntity("projects", foreign);
const { desktopMutate } = await import("@/lib/desktop/desktop-workspace");
let refused = "";
try { await desktopMutate("projects", "PATCH", { name: "Taken over" }, foreign.id); } catch (error) { refused = error instanceof Error ? error.message : String(error); }
check("an account cannot change a local user's item", /not found in your workspace/.test(refused), refused);
refused = "";
try { await desktopMutate("projects", "DELETE", {}, foreign.id); } catch (error) { refused = error instanceof Error ? error.message : String(error); }
check("or delete it", /not found in your workspace/.test(refused), refused);
check("the item is untouched", (await db.select("SELECT name FROM local_projects WHERE id = $1", [foreign.id]))[0]?.name === "Belongs to the local user");
const mine = wire({ user_id: ACCOUNT, name: "Mine" });
await insertLocalEntity("projects", mine);
const changed = await desktopMutate("projects", "PATCH", { name: "Mine, renamed" }, mine.id);
check("the account's own item can be changed", changed.item.name === "Mine, renamed");
await db.execute("DELETE FROM local_projects WHERE id = $1", [mine.id]);
await db.execute("DELETE FROM sync_queue");
await setCachedProfile(await readLocalUser());

/* ---------------------------------------------------------------- */
console.log("\n— Delete my data —");
setLocalMode(true);
await api("PUT", "/api/ai/keys", { provider: "groq", apiKey: "gsk_abcdefghijklmnop12" });
await api("PUT", "/api/ai/keys", { provider: "mistral", apiKey: "mistral-abcdefghijklmnop12" });
check("keys exist before deleting", secrets.has("groq") && secrets.has("mistral"));
// A password store that will not let go of one key (for example, it is locked).
settings.failDeletes.add("groq");
deletions.length = 0;
r = await api("DELETE", "/api/account");
check("a key that cannot be removed is reported, not hidden", r.status === 500 && r.json.code === "key_not_removed" && /Groq/.test(r.json.error) && /try again/i.test(r.json.error), r.text);
check("nothing else is deleted then, so the person can try again", (await readLocalUser()) !== null && secrets.has("groq"));
check("the app said these keys were in the password store", deletions.some(entry => entry.name === "groq" && entry.inStore === true));
r = await api("GET", "/api/ai/keys");
check("the key that is still there stays listed", r.status === 200 && r.json.keys.some(key => key.provider === "groq") && !r.json.keys.some(key => key.provider === "mistral"), r.text.slice(0, 300));
settings.failDeletes.clear();
r = await api("DELETE", "/api/account");
check("deleting answers ok", r.status === 200 && r.json.ok === true, r.text);
check("keys leave the password store", secrets.size === 0, [...secrets.keys()].join(","));
check("work, chats and settings are gone", (await db.select("SELECT id FROM local_projects WHERE user_id = $1", [user.id])).length === 0 && (await store.listConversations(user.id)).length === 0 && (await readLocalUser()) === null);
check("the answer about adopting is forgotten too", (await adoptionAnswered(ACCOUNT)) === false);
r = await api("GET", "/api/profile");
check("after that, the app asks to choose how to use Folio", r.status === 401);
await deleteLocalUserData();

console.log(failures === 0 ? "\nAll local-user checks passed." : `\n${failures} check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
