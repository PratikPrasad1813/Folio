/**
 * Folio AI on this computer, for someone who is signed in to a Folio account.
 *
 * Their Folio AI requests normally go to Folio's server, which cannot reach a model on this computer. When they have
 * switched on Folio AI or Folio AI Lite (see ondevice-choice.ts), the desktop app answers the reply request itself, on
 * this computer, and the server is never asked to write it. Everything else (chats, tasks, the workspace, saving the
 * plan) still goes to their account as usual. The page cannot tell the difference.
 *
 * Only a few requests are touched. When nothing is switched on, `answerForAccount` returns null at once and the
 * request goes to the server untouched.
 */
import { AIRequestError } from "@/lib/folio-ai/errors";
import type { ContextEvent } from "@/lib/folio-ai/workspace-context";
import { getCachedProfile } from "@/lib/desktop/local-db";
import { activeOnDeviceModel, chooseOnDeviceModel, onDeviceConfig } from "@/lib/desktop/ondevice-choice";
import { generateReply } from "@/lib/desktop/local-api/ai-reply";
import { failure, ok, readBody } from "@/lib/desktop/local-api/respond";
import { loadLocalSearchConfig, removeSearchKey, saveSearchKey, searchKeyStatus } from "@/lib/desktop/local-api/search-key";
import { listModelInfo } from "@/lib/folio-ai/provider-check";
import { isOnDeviceProviderId } from "@/lib/folio-ai/provider-catalog";

const claimed = new Set<string>();

/** The account's calendar events (kept by Folio's server), or null when Google Calendar is not connected. */
async function accountEvents(from: string, to: string): Promise<ContextEvent[] | null> {
  const response = await fetch(`/api/integrations/google/events?from=${from}&to=${to}`, { cache: "no-store" });
  if (!response.ok) throw new Error("The calendar could not be read.");
  const body = (await response.json()) as { connected?: boolean; events?: ContextEvent[] };
  return body.connected ? body.events ?? [] : null;
}

async function preferences() {
  const response = await fetch("/api/ai/preferences", { cache: "no-store" });
  if (!response.ok) return undefined;
  const body = (await response.json().catch(() => null)) as { preferences?: Record<string, unknown> } | null;
  return body?.preferences as never;
}

export async function answerForAccount(path: string, method: string, makeRequest: () => Promise<Request>, forward: () => Promise<Response>): Promise<Response | null> {
  const route = path.split(/[?#]/)[0];
  const active = await activeOnDeviceModel();
  if (!active) return null;
  const request = await makeRequest();

  try {
    if (route === "/api/ai/generate" && method === "GET") return ok({ configured: true, provider: active, model: active });

    if (route === "/api/ai/generate" && method === "POST") {
      return await generateReply(request, {
        getConfig: () => onDeviceConfig(active),
        startTask: async taskId => {
          // The task itself is kept by the account; this only makes sure one task asks for one reply.
          if (claimed.has(taskId)) throw new AIRequestError("This task has already started an AI request. Start a new message to retry.", 409, "request_already_started");
          if (claimed.size > 200) claimed.clear();
          claimed.add(taskId);
        },
        // The chat page checks the task in with the account itself every few seconds while a reply is written.
        touch: () => undefined,
        preferences,
        person: async () => {
          const profile = await getCachedProfile();
          return profile ? { name: profile.name, timezone: profile.timezone || "UTC" } : null;
        },
        // A model on this computer searches with a key kept on this computer, never the one saved with the account.
        search: loadLocalSearchConfig,
        events: accountEvents,
        note: "## Where this reply is written\nYou are running on the person's own computer. Their workspace is in the snapshot below.",
      });
    }

    // While Folio AI on this computer is on, its search key is the one kept on this computer (the account's key is
    // for the cloud models, which are searched for by Folio's server).
    if (route === "/api/ai/search-key") {
      if (method === "GET") return ok(await searchKeyStatus());
      if (method === "PUT") {
        await saveSearchKey(await readBody(request, 2_048));
        return ok(await searchKeyStatus());
      }
      if (method === "DELETE") {
        await removeSearchKey();
        return ok(await searchKeyStatus());
      }
    }

    // The model switcher asks for the models of the provider in use; Folio AI has one fixed model.
    if (route === "/api/ai/keys/models" && method === "POST") {
      const asked = (await request.clone().json().catch(() => null)) as { provider?: unknown } | null;
      if (isOnDeviceProviderId(asked?.provider)) return ok({ models: await listModelInfo(asked.provider, "") });
      return null;
    }

    if (route === "/api/ai/keys" && method === "GET") {
      let status: Record<string, unknown> = { vaultReady: true, vaultMessage: null, keys: [] };
      try {
        const answer = await forward();
        if (answer.ok) status = (await answer.json()) as Record<string, unknown>;
      } catch {
        // Offline: the saved keys cannot be listed, but Folio AI on this computer still works.
      }
      const keys = Array.isArray(status.keys) ? (status.keys as Record<string, unknown>[]).map(key => ({ ...key, active: false })) : [];
      return ok({ ...status, keys, active: { provider: active, model: active, last4: "" } });
    }

    if (route === "/api/ai/keys" && method === "PUT") {
      const text = await request.clone().text();
      const answer = await forward();
      // Choosing a key as the one to use replaces Folio AI on this computer.
      let makeActive = true;
      try { makeActive = (JSON.parse(text) as { makeActive?: unknown }).makeActive !== false; } catch { /* the server says what is wrong */ }
      if (answer.ok && makeActive) await chooseOnDeviceModel(null);
      return answer;
    }
  } catch (error) {
    return failure(error);
  }
  return null;
}
