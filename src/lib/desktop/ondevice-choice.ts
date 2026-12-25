"use client";

/**
 * Which on-computer model (Folio AI or Folio AI Lite) the person has switched on, kept on this computer only.
 * It works the same for a local user and for someone signed in to an account: it belongs to the computer, not
 * to a Folio account, and nothing about it is ever sent to Folio.
 *
 * Switching one on makes it the one Folio AI uses. Saving a key and making it active (see local-api/ai-keys
 * and ondevice-overlay) switches it off again, so there is always exactly one thing in use.
 */
import { getLocalKvJson, LOCAL_KV_KEYS, setLocalKvJson } from "@/lib/desktop/local-db";
import { deviceFetch } from "@/lib/desktop/local-api/device";
import { onDeviceStart } from "@/lib/desktop/ondevice";
import type { BYOKConfig } from "@/lib/folio-ai/byok-service";
import { isOnDeviceProviderId, type OnDeviceProviderId } from "@/lib/folio-ai/provider-catalog";

interface Choice {
  /** The model in use, or null when a cloud provider (or nothing) is in use. */
  active: OnDeviceProviderId | null;
}

async function read(): Promise<Choice> {
  const stored = await getLocalKvJson<Partial<Choice> | null>(LOCAL_KV_KEYS.onDevice, null);
  return { active: stored && typeof stored === "object" && isOnDeviceProviderId(stored.active) ? stored.active : null };
}

async function write(choice: Choice): Promise<void> {
  await setLocalKvJson(LOCAL_KV_KEYS.onDevice, choice);
}

/** The model that is switched on, or null. Never throws: an unreadable setting means "not switched on". */
export async function activeOnDeviceModel(): Promise<OnDeviceProviderId | null> {
  try {
    return (await read()).active;
  } catch {
    return null;
  }
}

/** Switches a model on (or, with null, off). */
export async function chooseOnDeviceModel(model: OnDeviceProviderId | null): Promise<void> {
  await write({ active: model });
}

/** What the AI code needs to talk to the model: it is started first if it is not running. */
export async function onDeviceConfig(model: OnDeviceProviderId): Promise<BYOKConfig> {
  const engine = await onDeviceStart(model);
  return { provider: model, apiKey: engine.apiKey, model, baseURL: engine.baseUrl, device: { fetch: deviceFetch } };
}
