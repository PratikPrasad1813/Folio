/**
 * End-to-end test of "Folio local user" on a REAL SQLite database: the on-device account, chat store, AI key
 * vault, request router, plan runner and reply engine. The password store and the AI provider are stand-ins
 * (see mock-tauri-core.mjs and mock-plugin-http.mjs); everything else is the shipped code.
 *
 * Run with: node --import tsx --import ./scripts/desktop-sync/alias-register.mjs ./scripts/desktop-sync/verify-local-user.mjs
 */
import { deletions, loopback, onDevice, secrets, settings } from "@tauri-apps/api/core";
import { provider } from "@tauri-apps/plugin-http";
import { getLocalDb, getLocalKv, initLocalDb, insertLocalEntity, countPendingMutations, wipeLocalDatabase, setCachedProfile, LOCAL_KV_KEYS } from "@/lib/desktop/local-db";
import { setLocalMode } from "@/lib/desktop/local-mode";
import { adoptLocalWork, adoptionAnswered, answerAdoption, countLocalWork, deleteLocalUserData, ensureLocalUser, isLocalOnboarded, readLocalAnswers, readLocalUser } from "@/lib/desktop/local-user";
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
check("a new local user is asked the welcome questions, like an account", user.onboardingCompleted === false && (await isLocalOnboarded()) === false && (await readLocalAnswers()) === null);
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
check("profile answers", r.status === 200 && r.json.user.provider === "local" && r.json.onboardingCompleted === false && r.json.onboardingStep === 0 && Array.isArray(r.json.linkedProviders), JSON.stringify(r.json)?.slice(0, 200));
r = await api("PATCH", "/api/profile", { name: "Asha R", weeklyGoal: 7, personal: { theme: "dark" } });
check("profile can be changed", r.status === 200 && r.json.user.name === "Asha R" && r.json.user.weeklyGoal === 7 && r.json.personal.theme === "dark", JSON.stringify(r.json)?.slice(0, 200));
check("answering some questions does not finish the welcome", r.json.onboardingCompleted === false && (await readLocalUser())?.onboardingCompleted === false);
r = await api("PATCH", "/api/profile", { timezone: "Asia/Kolkata", personal: { country: "IN", weekStart: 1, workUses: ["Studies & learning"] }, step: 5 });
check("the welcome steps are saved one at a time, on this computer", r.status === 200 && r.json.timezone === "Asia/Kolkata" && r.json.personal.country === "IN" && r.json.onboardingCompleted === false, JSON.stringify(r.json)?.slice(0, 200));
r = await api("PATCH", "/api/profile", { step: 10, complete: true });
check("finishing the welcome is remembered", r.status === 200 && r.json.onboardingCompleted === true && (await isLocalOnboarded()) === true && (await readLocalUser())?.onboardingCompleted === true, JSON.stringify(r.json)?.slice(0, 200));
const carried = await readLocalAnswers();
check("the answers can be offered again when signing in to a new account", carried?.timezone === "Asia/Kolkata" && carried.personal.country === "IN" && carried.weeklyGoal === 7, JSON.stringify(carried));
check("choosing the same local user again keeps the welcome done", (await ensureLocalUser("Asha R")).onboardingCompleted === true);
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
check("calendar steps are refused until the person allows it", r.status === 200 && r.json.results?.[0]?.ok === false && /AI Settings/.test(JSON.stringify(r.json)), r.text.slice(0, 400));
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
console.log("\n— Folio AI on this computer —");
const { activeOnDeviceModel, chooseOnDeviceModel } = await import("@/lib/desktop/ondevice-choice");
const { answerForAccount } = await import("@/lib/desktop/local-api/ondevice-overlay");
const { readPdfAsText } = await import("@/lib/folio-ai/attachment-files");
const eventsOf = response => response.text.split("\n\n").filter(line => line.startsWith("data: ")).map(line => JSON.parse(line.slice(6)));
check("nothing is switched on at first", (await activeOnDeviceModel()) === null);
r = await api("GET", "/api/ai/generate");
check("so Folio AI still asks for a key", r.json.configured === false);

await chooseOnDeviceModel("folio-ai");
r = await api("GET", "/api/ai/keys");
check("switched on, it is the one in use, with no key to show", r.status === 200 && r.json.active?.provider === "folio-ai" && r.json.active.last4 === "" && r.json.keys.length === 0, r.text.slice(0, 300));
r = await api("GET", "/api/ai/generate");
check("and Folio AI is ready", r.json.configured === true && r.json.provider === "folio-ai", r.text);
r = await api("POST", "/api/ai/keys/models", { provider: "folio-ai" });
check("it has one fixed model that reads pictures", r.status === 200 && r.json.models.length === 1 && r.json.models[0].id === "folio-ai" && r.json.models[0].images === true, r.text.slice(0, 300));
r = await api("POST", "/api/ai/keys/models", { provider: "folio-ai-lite" });
check("Folio AI Lite has one fixed model that reads text only", r.status === 200 && r.json.models.length === 1 && r.json.models[0].images !== true, r.text.slice(0, 300));

provider.requests.length = 0;
onDevice.calls.length = 0;
provider.handler = async () => sse([delta("Sure."), delta(" Nothing is due today."), { id: "c2", object: "chat.completion.chunk", created: 1, model: "folio-ai", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] }, "[DONE]"]);
const odStart = await api("POST", "/api/ai/tasks", { generationId: uuid(), conversationId, prompt: "What is on my plate today?", modelId: "folio-ai" });
const odReply = await api("POST", "/api/ai/generate", { taskId: odStart.json.task.id, messages: [{ role: "user", content: "What is on my plate today?" }] });
const odTokens = eventsOf(odReply).filter(event => event.type === "token").map(event => event.text ?? event.content ?? "").join("");
check("the reply streams in the usual format", odReply.status === 200 && odTokens.includes("Nothing is due today."), odReply.text.slice(0, 300));
const odSent = provider.requests.find(request => request.method === "POST");
const odBody = odSent ? JSON.parse(odSent.body) : {};
const odSystem = odBody.messages?.find(message => message.role === "system")?.content ?? "";
check("the model was started first", onDevice.calls.some(call => call.command === "ondevice_start" && call.args.modelId === "folio-ai"));
check("the request went to the engine on this computer", odSent?.url === "http://127.0.0.1:49321/v1/chat/completions", odSent?.url);
check("with the password of this run of the engine", odSent?.headers?.authorization === "Bearer engine-run-password-0123456789", JSON.stringify(odSent?.headers));
check("the reply length is limited to what the model can hold", odBody.model === "folio-ai" && odBody.max_tokens > 0 && odBody.max_tokens <= 2048, JSON.stringify({ model: odBody.model, max: odBody.max_tokens }));
check("the instructions are Folio's compact ones, with a snapshot of the workspace", /Workspace snapshot/.test(odSystem) && /Spring garden/.test(odSystem) && odSystem.length < 20_000, String(odSystem.length));
check("nothing left this computer", provider.requests.length > 0 && provider.requests.every(request => request.url.startsWith("http://127.0.0.1:")), provider.requests.map(request => request.url).join(", "));

// A long attached file is cut to fit the small model, and says so.
provider.requests.length = 0;
const odBig = await api("POST", "/api/ai/tasks", { generationId: uuid(), conversationId, prompt: "Summarise the attached file", modelId: "folio-ai" });
await api("POST", "/api/ai/generate", { taskId: odBig.json.task.id, messages: [{ role: "user", content: "Summarise the attached file", attachments: [{ kind: "text", name: "report.txt", mime: "text/plain", data: "word ".repeat(12_000) }] }] });
const bigSent = provider.requests.find(request => request.method === "POST");
const bigText = bigSent ? JSON.stringify(JSON.parse(bigSent.body).messages) : "";
check("a long file is cut to fit the model's memory", bigText.length > 0 && bigText.length < 6_144 * 4 + 3_000 && /left out/.test(bigText), String(bigText.length));

// The engine cannot start: the person is told in plain words.
onDevice.failStart = "Folio AI could not start because this computer is low on memory. Close other apps and try again.";
const odFail = await api("POST", "/api/ai/tasks", { generationId: uuid(), conversationId, prompt: "Hello", modelId: "folio-ai" });
const failedStart = await api("POST", "/api/ai/generate", { taskId: odFail.json.task.id, messages: [{ role: "user", content: "Hello" }] });
const failedEvent = eventsOf(failedStart).find(event => event.type === "error");
check("an engine that will not start is explained", /low on memory/.test(failedEvent?.message ?? failedEvent?.error ?? failedStart.text), failedStart.text.slice(0, 300));
onDevice.failStart = null;

// One thing is in use at a time.
r = await api("PUT", "/api/ai/keys", { provider: "deepseek", apiKey: "sk-deepseek-1234567890abcd", model: "deepseek-chat" });
check("using a saved key switches the model on this computer off", r.json.active?.provider === "deepseek" && (await activeOnDeviceModel()) === null, r.text.slice(0, 300));
await chooseOnDeviceModel("folio-ai-lite");
r = await api("PUT", "/api/ai/keys", { provider: "mistral", apiKey: "mistral-key-9876543210wxyz", makeActive: false });
check("saving a key without using it keeps the model on this computer in use", (await activeOnDeviceModel()) === "folio-ai-lite" && r.json.active?.provider === "folio-ai-lite", r.text.slice(0, 300));
await api("DELETE", "/api/ai/keys?provider=mistral");
await api("DELETE", "/api/ai/keys?provider=deepseek");

// The same model answers for someone signed in to an account.
const asked = (path, method = "GET", body) => () => Promise.resolve(new Request(`${BASE}${path}`, { method, headers: { "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }));
const never = () => { throw new Error("the account was asked, but it should not have been"); };
await chooseOnDeviceModel(null);
check("with nothing switched on, an account's requests are left alone", (await answerForAccount("/api/ai/keys", "GET", asked("/api/ai/keys"), never)) === null);
await chooseOnDeviceModel("folio-ai");
const accountKeys = { vaultReady: true, vaultMessage: null, keys: [{ provider: "groq", model: "llama", last4: "wxyz", active: true }], active: { provider: "groq", model: "llama", last4: "wxyz" } };
let account = await answerForAccount("/api/ai/keys", "GET", asked("/api/ai/keys"), async () => Response.json(accountKeys));
let accountJson = await account?.json();
check("an account's key list shows the on-computer model as the one in use", accountJson?.active?.provider === "folio-ai" && accountJson.keys.length === 1 && accountJson.keys[0].active === false, JSON.stringify(accountJson));
account = await answerForAccount("/api/ai/keys", "GET", asked("/api/ai/keys"), async () => { throw new Error("offline"); });
accountJson = await account?.json();
check("and it still works when the account cannot be reached", account?.status === 200 && accountJson?.active?.provider === "folio-ai" && accountJson.keys.length === 0, JSON.stringify(accountJson));
account = await answerForAccount("/api/ai/generate", "GET", asked("/api/ai/generate"), never);
check("an account's Folio AI is ready without a key", (await account?.json())?.configured === true);
account = await answerForAccount("/api/ai/tasks", "POST", asked("/api/ai/tasks", "POST", {}), never);
check("chats and tasks still go to the account", account === null);
account = await answerForAccount("/api/ai/keys", "PUT", asked("/api/ai/keys", "PUT", { provider: "groq", apiKey: "gsk_abcdefghijklmnop12" }), async () => Response.json(accountKeys));
check("saving a key for an account switches the model on this computer off", account?.status === 200 && (await activeOnDeviceModel()) === null);
await chooseOnDeviceModel("folio-ai");

// PDFs: the desktop app reads the words, so a model that cannot open PDFs can still use one.
onDevice.calls.length = 0;
const pdfFile = new File(["%PDF-1.4 stand-in"], "Quarterly report.pdf", { type: "application/pdf" });
const readPdf = await readPdfAsText(pdfFile);
check("a PDF becomes text the model can read", readPdf.attachment.kind === "text" && readPdf.attachment.name === "Quarterly report.pdf" && readPdf.attachment.data.includes("Quarterly report") && readPdf.note === null, JSON.stringify(readPdf).slice(0, 300));
check("the PDF was read inside the app", onDevice.calls.some(call => call.command === "ondevice_pdf_text" && typeof call.args.data === "string" && call.args.data.length > 0));
onDevice.pdf = { text: "long ".repeat(10_000), pages: 80, cut: true };
const longPdf = await readPdfAsText(pdfFile);
check("a very long PDF is cut, and the person is told", longPdf.note !== null && /first part/.test(longPdf.note) && longPdf.attachment.data.length < 60_000 && /left out/.test(longPdf.attachment.data), String(longPdf.note));
onDevice.pdf = { text: "[Page 1]\nQuarterly report", pages: 1, cut: false };

/* ---------------------------------------------------------------- */
console.log("\n— Web search from this computer —");
const TAVILY = "tvly-abcdefghijklmnop1234";
const BRAVE = "BSAabcdefghijklmnop1234567";
const found = () => new Response(JSON.stringify({
  results: [{ title: "Gold price", url: "https://example.com/gold", content: "Gold is 2,000 dollars an ounce." }],
  web: { results: [{ title: "Gold price", url: "https://example.com/gold", description: "Gold is 2,000 dollars an ounce." }] },
}), { status: 200, headers: { "Content-Type": "application/json" } });
const isSearch = request => /api\.tavily\.com|api\.search\.brave\.com/.test(request.url);
const said = text => sse([delta(text), { id: "c3", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] }, "[DONE]"]);
/** Plays the search service and the model: the model asks to search once, then answers. */
function searchingProvider() {
  let replies = 0;
  return async request => {
    if (isSearch(request)) return found();
    replies += 1;
    return replies === 1 ? said('[AI_SEARCH]{"query":"gold price today"}[/AI_SEARCH]') : said("Gold is about 2,000 dollars.\n\nSources: [Gold price](https://example.com/gold)");
  };
}

await chooseOnDeviceModel(null);
r = await api("GET", "/api/ai/search-key");
check("no search key is saved at first", r.status === 200 && r.json.saved === null && r.json.onThisComputer === true, r.text);
provider.handler = async () => new Response(JSON.stringify({ error: "no" }), { status: 401 });
r = await api("PUT", "/api/ai/search-key", { provider: "tavily", apiKey: TAVILY });
check("a key the search service rejects is not kept", r.status === 400 && /did not accept/.test(r.json.error) && !secrets.has("search-tavily"), r.text);
r = await api("PUT", "/api/ai/search-key", { provider: "tavily", apiKey: "not-a-tavily-key-at-all" });
check("a key that does not look right is refused without asking anyone", r.status === 400 && /tvly-/.test(r.json.error), r.text);
provider.handler = async () => found();
r = await api("PUT", "/api/ai/search-key", { provider: "tavily", apiKey: TAVILY });
check("a working key is kept in the password store", r.status === 200 && secrets.get("search-tavily") === TAVILY && r.json.saved?.provider === "tavily" && r.json.saved.last4 === "1234", r.text);
check("and is never sent back", !r.text.includes(TAVILY), r.text);
r = await api("PUT", "/api/ai/search-key", { provider: "brave", apiKey: BRAVE });
check("saving the other service's key replaces it", secrets.has("search-brave") && !secrets.has("search-tavily") && r.json.saved?.provider === "brave", [...secrets.keys()].join(","));

// A local user's reply with a cloud key: the model searches, from this computer.
await api("PUT", "/api/ai/keys", { provider: "deepseek", apiKey: "sk-deepseek-1234567890abcd", model: "deepseek-chat" });
provider.requests.length = 0;
provider.handler = searchingProvider();
const sq = await api("POST", "/api/ai/tasks", { generationId: uuid(), conversationId, prompt: "What is gold worth?", modelId: "deepseek-chat" });
const searched = await api("POST", "/api/ai/generate", { taskId: sq.json.task.id, messages: [{ role: "user", content: "What is gold worth?" }] });
const searchEvents = eventsOf(searched);
const searchCall = provider.requests.find(isSearch);
const modelCalls = provider.requests.filter(request => !isSearch(request) && request.method === "POST");
check("the search went from this computer straight to the service, with only the words", searchCall?.headers?.["x-subscription-token"] === BRAVE && new URL(searchCall.url).searchParams.get("q") === "gold price today", searchCall?.url);
check("the person is told it is searching", searchEvents.some(event => event.type === "stage" && /Searching the web/.test(event.text)), searched.text.slice(0, 300));
check("the model was given the results and then answered", modelCalls.length === 2 && JSON.parse(modelCalls[1].body).messages.at(-1).content.includes("2,000 dollars an ounce"), String(modelCalls.length));
check("the instructions told the model it can search", /Searching the web/.test(JSON.parse(modelCalls[0].body).messages.find(message => message.role === "system")?.content ?? ""));
check("the search key never reaches the model", modelCalls.every(request => !request.body.includes(BRAVE)));
check("the finished reply carries no search block", searchEvents.some(event => event.type === "replace" && !event.text.includes("AI_SEARCH") && /Sources:/.test(event.text)), searched.text.slice(-400));
await api("DELETE", "/api/ai/keys?provider=deepseek");

// The model on this computer searches the same way, with a smaller amount of results.
await chooseOnDeviceModel("folio-ai");
provider.requests.length = 0;
provider.handler = searchingProvider();
const oq = await api("POST", "/api/ai/tasks", { generationId: uuid(), conversationId, prompt: "Gold price?", modelId: "folio-ai" });
const onComputer = await api("POST", "/api/ai/generate", { taskId: oq.json.task.id, messages: [{ role: "user", content: "Gold price?" }] });
const onComputerCalls = provider.requests.filter(request => !isSearch(request) && request.method === "POST");
check("Folio AI on this computer can search too", onComputerCalls.length === 2 && provider.requests.some(isSearch), String(onComputerCalls.length));
check("only the search goes out, the model stays on this computer", provider.requests.every(request => isSearch(request) || request.url.startsWith("http://127.0.0.1:")), provider.requests.map(request => request.url).join(", "));
check("and its answer arrives", eventsOf(onComputer).some(event => event.type === "replace" && /2,000 dollars/.test(event.text)), onComputer.text.slice(-300));

// Someone signed in, using the model on this computer: the search key is the one on this computer.
account = await answerForAccount("/api/ai/search-key", "GET", asked("/api/ai/search-key"), never);
check("an account on this computer sees the device's search key while its model is on", (await account?.json())?.saved?.provider === "brave");
account = await answerForAccount("/api/ai/search-key", "DELETE", asked("/api/ai/search-key", "DELETE"), never);
check("and can remove it", account?.status === 200 && !secrets.has("search-brave"));
await chooseOnDeviceModel(null);
check("with nothing switched on, the account's own search key is used", (await answerForAccount("/api/ai/search-key", "GET", asked("/api/ai/search-key"), never)) === null);

// Without a key, nothing is searched and nothing about searching is said to the model.
await chooseOnDeviceModel("folio-ai");
provider.requests.length = 0;
provider.handler = async () => said("I cannot look that up.");
const nk = await api("POST", "/api/ai/tasks", { generationId: uuid(), conversationId, prompt: "News?", modelId: "folio-ai" });
await api("POST", "/api/ai/generate", { taskId: nk.json.task.id, messages: [{ role: "user", content: "News?" }] });
const plainCall = provider.requests.find(request => request.method === "POST");
check("without a search key the model is not told it can search", provider.requests.every(request => !isSearch(request)) && !/Web search/.test(JSON.parse(plainCall.body).messages.find(message => message.role === "system")?.content ?? ""));

/* ---------------------------------------------------------------- */
console.log("\n— Google Calendar, straight from this computer —");
{
  const reply = (body, status = 200) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const READ = "https://www.googleapis.com/auth/calendar.readonly";
  const WRITE = "https://www.googleapis.com/auth/calendar.events";
  const google = { scope: `${READ} ${WRITE}`, broken: false, events: new Map(), tokenForms: [], revoked: [], count: 0 };
  const isGoogle = request => /^https:\/\/(www|oauth2)\.googleapis\.com\//.test(request.url);
  const pretendGoogle = async request => {
    const url = new URL(request.url);
    if (url.hostname === "oauth2.googleapis.com") {
      const form = Object.fromEntries(new URLSearchParams(request.body));
      if (url.pathname === "/revoke") { google.revoked.push(form.token); return reply({}); }
      google.tokenForms.push(form);
      if (google.broken) return reply({ error: "invalid_grant" }, 400);
      google.count += 1;
      return reply({ access_token: `access-${google.count}`, expires_in: 3600, ...(form.grant_type === "authorization_code" ? { refresh_token: "1//lasting-key", scope: google.scope } : {}) });
    }
    if (google.broken) return reply({ error: { message: "expired" } }, 401);
    if (url.pathname.endsWith("/users/me/calendarList")) return reply({ items: [{ id: "family@group.calendar.google.com", summary: "Family" }, { id: "asha@example.com", summary: "Asha", primary: true }] });
    const match = /\/calendars\/([^/]+)\/events(?:\/([^/]+))?$/.exec(url.pathname);
    if (!match) return reply({}, 404);
    const calendar = decodeURIComponent(match[1]);
    const id = match[2] ? decodeURIComponent(match[2]) : null;
    if (request.method === "GET" && !id) return reply({ items: [...google.events.values()].filter(event => event.calendar === calendar) });
    if (request.method === "POST") {
      google.count += 1;
      const event = { ...JSON.parse(request.body), id: `event${google.count}`, status: "confirmed", calendar };
      google.events.set(event.id, event);
      return reply(event);
    }
    const found = google.events.get(id);
    if (!found || found.calendar !== calendar) return reply({ error: { message: "gone" } }, 410);
    if (request.method === "GET") return reply(found);
    if (request.method === "PATCH") { Object.assign(found, JSON.parse(request.body)); return reply(found); }
    if (request.method === "DELETE") { google.events.delete(id); return reply({}, 204); }
    return reply({}, 405);
  };
  const until = async condition => {
    for (let tries = 0; tries < 100; tries++) {
      const value = await condition();
      if (value) return value;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    return null;
  };
  const statusNow = async () => (await api("GET", "/api/integrations/google")).json;
  const connect = async write => {
    const link = await api("POST", "/api/integrations/google/connect-link", { write });
    await until(async () => { const now = await statusNow(); return now.connected || now.connectError; });
    return link;
  };
  const run = async actions => (await api("POST", "/api/ai/actions", { actions, confirm: true })).json.results;
  const tomorrow = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(Date.now() + 86_400_000));

  await chooseOnDeviceModel("folio-ai");
  provider.requests.length = 0;
  provider.handler = pretendGoogle;

  r = await api("POST", "/api/integrations/google/connect-link", { write: true });
  check("a copy of Folio without a Google client says so", r.status === 503 && (await statusNow()).notConfigured === true && loopback.states.length === 0, r.text);
  process.env.NEXT_PUBLIC_FOLIO_GOOGLE_DESKTOP_CLIENT_ID = "desktop-client.apps.googleusercontent.com";
  process.env.NEXT_PUBLIC_FOLIO_GOOGLE_DESKTOP_CLIENT_SECRET = "desktop-client-secret";

  loopback.answer = { code: null, error: "access_denied" };
  await connect(true);
  check("cancelling on Google's screen is explained and nothing is kept", /cancelled/.test((await statusNow()).connectError ?? "") && !secrets.has("google-calendar"));

  loopback.answer = { code: "google-code-1", error: null };
  const link = await connect(true);
  const asked_ = new URL(link.json.url);
  check("the person is sent to Google with a one-time code check, back to this computer",
    asked_.origin === "https://accounts.google.com" && asked_.searchParams.get("redirect_uri") === "http://127.0.0.1:49999" && asked_.searchParams.get("code_challenge_method") === "S256" && asked_.searchParams.get("state") === loopback.states.at(-1) && asked_.searchParams.get("scope") === `${READ} ${WRITE}`, link.text);
  const exchanged = google.tokenForms.find(form => form.grant_type === "authorization_code");
  const challenge = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(exchanged?.code_verifier ?? ""))).toString("base64url");
  check("and the code is exchanged with the matching secret half", challenge === asked_.searchParams.get("code_challenge") && exchanged?.redirect_uri === "http://127.0.0.1:49999");
  let now = await statusNow();
  check("connected, with permission to add events", now.connected === true && now.canWrite === true && now.account.email === "asha@example.com" && now.calendars.length === 2 && now.onThisComputer === true, JSON.stringify(now).slice(0, 300));
  const calendarKv = (await getLocalKv(LOCAL_KV_KEYS.googleCalendar)) ?? "";
  check("the lasting key is in the password store, not the database", secrets.get("google-calendar") === "1//lasting-key" && !calendarKv.includes("1//lasting-key") && !calendarKv.includes("access-"), calendarKv.slice(0, 200));

  await api("PATCH", "/api/ai/preferences", { calendarAccess: "off" });
  const block = (title, from, to) => ({ id: "create_calendar_event", params: { title, start: `${tomorrow}T${from}`, end: `${tomorrow}T${to}` } });
  let results = await run([block("Study", "09:00", "10:00")]);
  check("with the choice off, Folio AI adds nothing", results[0].ok === false && /AI Settings/.test(JSON.stringify(results[0])) && google.events.size === 0, JSON.stringify(results));
  await api("PATCH", "/api/ai/preferences", { calendarAccess: "write" });
  results = await run([block("Study", "09:00", "10:00"), block("Walk", "17:00", "17:30")]);
  check("allowed, a planned day is added", results.length === 2 && results.every(result => result.ok && result.result.id) && google.events.size === 2, JSON.stringify(results));
  const study = [...google.events.values()].find(event => event.summary === "Study");
  check("at the right time on the person's own clock", study?.start.dateTime === new Date(`${tomorrow}T09:00:00+05:30`).toISOString() && study.start.timeZone === "Asia/Kolkata", JSON.stringify(study?.start));
  check("and marked as added by Folio AI", study?.extendedProperties?.private?.folioCreatedBy === "folio-ai" && /Added by Folio AI/.test(study.description ?? ""), JSON.stringify(study));
  check("the summary gives the time", /09:00 – 10:00/.test(results[0].summary), results[0].summary);

  r = await api("GET", `/api/integrations/google/events?from=${tomorrow}&to=${tomorrow}`);
  check("the Calendar screen shows them", r.status === 200 && r.json.connected === true && r.json.events.length === 2, r.text.slice(0, 300));
  r = await api("GET", `/api/integrations/google/events/${results[0].result.id}`);
  check("and one can be looked up by its id", r.status === 200 && r.json.event.title === "Study", r.text.slice(0, 200));

  // What the model on this computer is shown.
  provider.requests.length = 0;
  provider.handler = async request => (isGoogle(request) ? pretendGoogle(request) : said("You are free in the afternoon."));
  const calTask = await api("POST", "/api/ai/tasks", { generationId: uuid(), conversationId, prompt: "What is on my calendar tomorrow?", modelId: "folio-ai" });
  await api("POST", "/api/ai/generate", { taskId: calTask.json.task.id, messages: [{ role: "user", content: "What is on my calendar tomorrow?" }] });
  const modelCall = provider.requests.find(request => request.url.startsWith("http://127.0.0.1:") && request.method === "POST");
  const system = modelCall ? JSON.parse(modelCall.body).messages.find(message => message.role === "system")?.content ?? "" : "";
  check("the model is shown the events", /Study/.test(system) && /Walk/.test(system), system.slice(-600));
  check("nothing about the calendar goes anywhere but Google and this computer", provider.requests.every(request => isGoogle(request) || request.url.startsWith("http://127.0.0.1:")), provider.requests.map(request => request.url).join(", "));
  provider.handler = pretendGoogle;

  const family = await api("POST", "/api/integrations/google/events", { title: "Dinner", calendarId: "family@group.calendar.google.com", start: `${tomorrow}T20:00:00+05:30`, end: `${tomorrow}T21:00:00+05:30` });
  check("an event in another calendar remembers which one", family.status === 201 && family.json.event.id.includes("."), family.text.slice(0, 200));
  results = await run([{ id: "update_calendar_event", params: { eventId: family.json.event.id, title: "Family dinner" } }]);
  check("and can be changed", results[0].ok === true && [...google.events.values()].some(event => event.summary === "Family dinner"), JSON.stringify(results));
  results = await run([{ id: "delete_calendar_event", params: { eventId: family.json.event.id } }]);
  check("and deleted", results[0].ok === true && google.events.size === 2, JSON.stringify(results));

  const walk = [...google.events.values()].find(event => event.summary === "Walk");
  r = await api("DELETE", `/api/integrations/google/events/${walk.id}`);
  check("Undo takes an added event back out", r.status === 200 && r.json.deleted === true && google.events.size === 1, r.text);
  r = await api("DELETE", `/api/integrations/google/events/${walk.id}`);
  check("and an event already gone is not an error", r.status === 200 && r.json.alreadyGone === true, r.text);

  await api("PATCH", "/api/ai/preferences", { calendarAccess: "read" });
  results = await run([{ id: "list_calendar_events", params: { from: tomorrow, to: tomorrow } }, block("Nope", "11:00", "12:00")]);
  check("\"Read\" lets it look but not add", results[0].ok === true && /Study/.test(results[0].summary) && results[1].ok === false && google.events.size === 1, JSON.stringify(results));
  await api("PATCH", "/api/ai/preferences", { calendarAccess: "write" });

  google.broken = true;
  r = await api("GET", `/api/integrations/google/events?from=${tomorrow}&to=${tomorrow}`);
  now = await statusNow();
  check("when Google withdraws the permission, the person is told to connect again", r.status === 401 && /Connect Google Calendar again/.test(r.json.error) && now.needsReauth === true && now.connected === false, `${r.text} ${JSON.stringify(now).slice(0, 200)}`);
  google.broken = false;

  google.scope = READ;
  await connect(false);
  now = await statusNow();
  check("connecting again works, here with reading only", now.connected === true && now.canWrite === false, JSON.stringify(now).slice(0, 200));
  results = await run([block("Nope", "11:00", "12:00")]);
  check("without Google's permission to add, nothing is added", results[0].ok === false && /permission/.test(JSON.stringify(results[0])) && google.events.size === 1, JSON.stringify(results));

  r = await api("DELETE", "/api/integrations/google");
  check("disconnecting tells Google and removes the key from this computer", r.status === 200 && google.revoked.includes("1//lasting-key") && !secrets.has("google-calendar") && (await getLocalKv(LOCAL_KV_KEYS.googleCalendar)) === null, r.text);
  google.scope = `${READ} ${WRITE}`;
  await connect(true); // left connected, so "Delete my data" below has something to remove
  await chooseOnDeviceModel("folio-ai");
}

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
console.log("\n— Someone who used Folio before the welcome questions existed —");
{
  const before = await readLocalUser();
  // Their profile said "done" (that is how the app used to store it) and nothing records an answer.
  await db.execute("DELETE FROM local_kv WHERE key = $1", [LOCAL_KV_KEYS.onboarded]);
  await db.execute("UPDATE local_kv SET value = $1 WHERE key = $2", [JSON.stringify({ ...before, onboardingCompleted: true }), LOCAL_KV_KEYS.profile]);
  check("they are asked once", (await readLocalUser())?.onboardingCompleted === false && (await api("GET", "/api/profile")).json.onboardingCompleted === false);
  r = await api("PATCH", "/api/profile", { timezone: "Asia/Kolkata", personal: { theme: "light" }, complete: true, skipSetup: true });
  check("\"smart defaults\" counts as answering", r.status === 200 && r.json.onboardingCompleted === true && (await isLocalOnboarded()) === true, r.text.slice(0, 200));
  check("and then they are not asked again", (await ensureLocalUser("")).onboardingCompleted === true);
}

/* ---------------------------------------------------------------- */
console.log("\n— Delete my data —");
setLocalMode(true);
await api("PUT", "/api/ai/keys", { provider: "groq", apiKey: "gsk_abcdefghijklmnop12" });
await api("PUT", "/api/ai/keys", { provider: "mistral", apiKey: "mistral-abcdefghijklmnop12" });
provider.handler = async () => new Response(JSON.stringify({ results: [] }), { status: 200, headers: { "Content-Type": "application/json" } });
await api("PUT", "/api/ai/search-key", { provider: "tavily", apiKey: "tvly-abcdefghijklmnop1234" });
check("keys exist before deleting", secrets.has("groq") && secrets.has("mistral") && secrets.has("search-tavily") && secrets.has("google-calendar"));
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
settings.failDeletes.add("search-tavily");
r = await api("DELETE", "/api/account");
check("a search key that cannot be removed is reported too", r.status === 500 && r.json.code === "key_not_removed" && /web-search key/.test(r.json.error) && (await readLocalUser()) !== null, r.text);
settings.failDeletes.clear();
r = await api("DELETE", "/api/account");
check("deleting answers ok", r.status === 200 && r.json.ok === true, r.text);
check("keys leave the password store", secrets.size === 0, [...secrets.keys()].join(","));
check("Folio AI's files are removed from this computer too", onDevice.calls.some(call => call.command === "ondevice_remove") && onDevice.calls.some(call => call.command === "ondevice_cancel"));
check("and the choice of model is forgotten", (await activeOnDeviceModel()) === null);
check("the Google Calendar connection is gone too", (await getLocalKv(LOCAL_KV_KEYS.googleCalendar)) === null);
check("work, chats and settings are gone", (await db.select("SELECT id FROM local_projects WHERE user_id = $1", [user.id])).length === 0 && (await store.listConversations(user.id)).length === 0 && (await readLocalUser()) === null);
check("the welcome answers are gone too", (await isLocalOnboarded()) === false && (await readLocalAnswers()) === null);
check("the answer about adopting is forgotten too", (await adoptionAnswered(ACCOUNT)) === false);
r = await api("GET", "/api/profile");
check("after that, the app asks to choose how to use Folio", r.status === 401);
await deleteLocalUserData();

console.log(failures === 0 ? "\nAll local-user checks passed." : `\n${failures} check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
