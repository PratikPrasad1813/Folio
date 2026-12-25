/**
 * A local user's AI keys.
 *
 * The key itself lives in this computer's own password store (see device.ts). Only the provider, the model and the
 * last four characters are kept in the local database, which is all the screens ever show. Nothing is sent to Folio.
 */
import { getLocalKvJson, LOCAL_KV_KEYS, setLocalKvJson } from "@/lib/desktop/local-db";
import { AIRequestError } from "@/lib/folio-ai/errors";
import { apiKeyProblem, cleanApiKey, cleanModelId } from "@/lib/folio-ai/key-rules";
import { BYOK_PROVIDER_IDS, BYOK_PROVIDERS, isBYOKProviderId, isLocalProviderId, isOnDeviceProviderId, type BYOKProviderId } from "@/lib/folio-ai/provider-catalog";
import { describeModel, loadDirectory } from "@/lib/folio-ai/model-directory";
import { listModelInfo, testConnection } from "@/lib/folio-ai/provider-check";
import type { BYOKConfig } from "@/lib/folio-ai/byok-service";
import { deleteDeviceKey, deviceFetch, loadDeviceKey, saveDeviceKey, type KeyStorage } from "@/lib/desktop/local-api/device";
import { activeOnDeviceModel, chooseOnDeviceModel, onDeviceConfig } from "@/lib/desktop/ondevice-choice";

interface StoredKey {
  provider: BYOKProviderId;
  last4: string;
  model: string;
  active: boolean;
  updatedAt: string;
  /** Where the key is kept; "none" for Ollama and LM Studio, which have no key. */
  storage: KeyStorage | "none";
}

const FILE_NOTE = "This computer has no password store Folio can use, so your key is kept in a private file in Folio's data folder, readable only by you.";

/** Only the three things the screens show. */
export interface PublicKey { provider: BYOKProviderId; last4: string; model: string; active: boolean; updatedAt: string }

export function providerFrom(value: unknown, message: string): BYOKProviderId {
  if (isBYOKProviderId(value)) return value;
  throw new AIRequestError(message, 400, "invalid_provider");
}

async function readKeys(): Promise<StoredKey[]> {
  const stored = await getLocalKvJson<StoredKey[] | null>(LOCAL_KV_KEYS.aiKeys, null);
  if (!Array.isArray(stored)) return [];
  // A provider this version does not know (saved by a newer Folio) is left alone and not shown.
  return stored.filter(key => key && isBYOKProviderId(key.provider));
}

async function writeKeys(keys: StoredKey[]): Promise<void> {
  await setLocalKvJson(LOCAL_KV_KEYS.aiKeys, keys);
}

const toPublic = (key: StoredKey): PublicKey => ({ provider: key.provider, last4: key.last4, model: key.model, active: key.active, updatedAt: key.updatedAt });

export async function keyStatus() {
  const stored = (await readKeys()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const onDevice = await activeOnDeviceModel();
  // While Folio AI on this computer is switched on it is the one in use, so no saved key is shown as active.
  const keys = stored.map(toPublic).map(key => (onDevice ? { ...key, active: false } : key));
  const activeKey = keys.find(key => key.active) ?? null;
  const usesFile = stored.some(key => key.storage === "file");
  let active: (Pick<PublicKey, "provider" | "model" | "last4"> & { info?: unknown }) | null = null;
  if (onDevice) {
    active = { provider: onDevice, model: onDevice, last4: "" };
  } else if (activeKey) {
    const directory = await loadDirectory({ fetch: deviceFetch });
    active = { provider: activeKey.provider, model: activeKey.model, last4: activeKey.last4, info: describeModel(directory, activeKey.provider, activeKey.model) };
  }
  return { vaultReady: true, vaultMessage: usesFile ? FILE_NOTE : null, active, keys };
}

export interface SaveInput { provider: BYOKProviderId; apiKey?: string; model?: string; makeActive?: boolean }

export async function saveKey(input: SaveInput): Promise<void> {
  const meta = BYOK_PROVIDERS[input.provider];
  const model = cleanModelId(input.model, meta.defaultModel);
  const makeActive = input.makeActive !== false;
  const keys = await readKeys();
  const existing = keys.find(key => key.provider === input.provider);
  const now = new Date().toISOString();

  let last4 = existing?.last4 ?? "";
  let storage: StoredKey["storage"] = existing?.storage ?? "none";

  if (isLocalProviderId(input.provider)) {
    // Nothing secret to keep: only that the person chose it, and which model.
    last4 = "";
    storage = "none";
  } else if (input.apiKey !== undefined) {
    const key = cleanApiKey(input.apiKey);
    const bad = apiKeyProblem(input.provider, key);
    if (bad) throw new AIRequestError(bad, 400, "invalid_api_key");
    try {
      storage = await saveDeviceKey(input.provider, key);
    } catch (error) {
      throw new AIRequestError(error instanceof Error ? error.message : "Folio could not save your key on this computer.", 500, "key_not_saved");
    }
    last4 = key.slice(-4);
  } else if (!existing) {
    throw new AIRequestError("Paste your API key first.", 400, "api_key_required");
  }

  const next: StoredKey = { provider: input.provider, last4, model, active: existing?.active ?? false, updatedAt: now, storage };
  const others = keys.filter(key => key.provider !== input.provider);
  if (makeActive) {
    for (const other of others) other.active = false;
    next.active = true;
  } else if (!existing && !others.some(key => key.active)) {
    next.active = true;
  }
  await writeKeys([...others, next]);
  // Using a saved key (or an app such as Ollama) replaces Folio AI on this computer.
  if (makeActive) await chooseOnDeviceModel(null);
}

export async function removeKey(provider: BYOKProviderId): Promise<void> {
  const keys = await readKeys();
  const removed = keys.find(key => key.provider === provider);
  if (!removed) return;
  if (!isLocalProviderId(provider)) {
    try { await deleteDeviceKey(provider); } catch (error) {
      throw new AIRequestError(error instanceof Error ? error.message : "Folio could not remove your key from this computer.", 500, "key_not_removed");
    }
  }
  const left = keys.filter(key => key.provider !== provider).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  // The key in use was removed: hand over to the most recently saved one that is left.
  if (removed.active && left[0]) left[0].active = true;
  await writeKeys(left);
}

/**
 * Removes every key this person saved, from the password store and the list. Used when local data is deleted.
 * Returns the providers whose key could not be removed. Those stay in the list, so nothing is forgotten
 * that is still on the computer and the person can try again.
 */
export async function removeAllKeys(): Promise<string[]> {
  const raw = await getLocalKvJson<StoredKey[] | null>(LOCAL_KV_KEYS.aiKeys, null);
  const saved = Array.isArray(raw) ? raw.filter(key => key && typeof key.provider === "string") : [];
  // Every provider Folio knows (a key may be there even if the list was damaged), plus any the list names.
  const targets = new Map<string, boolean>();
  for (const id of BYOK_PROVIDER_IDS) if (!isLocalProviderId(id)) targets.set(id, false);
  for (const key of saved) {
    if (key.storage === "none") continue;
    targets.set(key.provider, targets.get(key.provider) === true || key.storage === "keychain");
  }
  const failed: string[] = [];
  for (const [provider, inStore] of targets) {
    try { await deleteDeviceKey(provider, inStore); } catch { failed.push(provider); }
  }
  await writeKeys(saved.filter(key => failed.includes(key.provider)));
  return failed;
}

/**
 * The key to use for a request: the one for `provider`, or the active one. Null when nothing is saved.
 * The request is made from this computer (`device`), never through Folio's server.
 */
export async function loadConfig(provider?: BYOKProviderId): Promise<BYOKConfig | null> {
  if (!provider) {
    const onDevice = await activeOnDeviceModel();
    if (onDevice) return onDeviceConfig(onDevice);
  }
  const keys = await readKeys();
  const chosen = provider ? keys.find(key => key.provider === provider) : keys.find(key => key.active);
  if (!chosen) return null;
  const model = chosen.model || BYOK_PROVIDERS[chosen.provider].defaultModel;
  if (isLocalProviderId(chosen.provider)) return { provider: chosen.provider, apiKey: "", model, device: { fetch: deviceFetch } };
  let secret: Awaited<ReturnType<typeof loadDeviceKey>>;
  try {
    secret = await loadDeviceKey(chosen.provider);
  } catch (error) {
    throw new AIRequestError(error instanceof Error ? error.message : "Folio could not open your saved AI key on this computer.", 500, "key_unreadable");
  }
  if (!secret?.value) {
    throw new AIRequestError("Folio can no longer find your saved AI key on this computer. Open AI Settings and paste your key again.", 409, "key_unreadable");
  }
  return { provider: chosen.provider, apiKey: secret.value, model, device: { fetch: deviceFetch } };
}

export async function listModels(body: Record<string, unknown>) {
  // Folio AI and Folio AI Lite are one fixed model each; nothing is asked of them.
  if (isOnDeviceProviderId(body.provider)) return { models: await listModelInfo(body.provider, "", { device: { fetch: deviceFetch } }) };
  const provider = providerFrom(body.provider, "Choose a provider first.");
  let apiKey = "";
  let chosen: string | undefined;
  if (isLocalProviderId(provider)) {
    chosen = (await readKeys()).find(key => key.provider === provider)?.model;
  } else if (typeof body.apiKey === "string" && body.apiKey.trim()) {
    apiKey = cleanApiKey(body.apiKey);
    const bad = apiKeyProblem(provider, apiKey);
    if (bad) throw new AIRequestError(bad, 400, "invalid_api_key");
  } else {
    const saved = await loadConfig(provider);
    if (!saved) throw new AIRequestError("Paste your API key first, then refresh the list.", 400, "api_key_required");
    apiKey = saved.apiKey;
    chosen = saved.model;
  }
  return { models: await listModelInfo(provider, apiKey, { keep: chosen, device: { fetch: deviceFetch } }) };
}

export async function testKey(body: Record<string, unknown>) {
  const provider = providerFrom(body.provider, "Choose a provider first.");
  const model = cleanModelId(body.model, BYOK_PROVIDERS[provider].defaultModel);
  let apiKey = "";
  if (isLocalProviderId(provider)) {
    apiKey = "";
  } else if (typeof body.apiKey === "string" && body.apiKey.trim()) {
    apiKey = cleanApiKey(body.apiKey);
    const bad = apiKeyProblem(provider, apiKey);
    if (bad) return { ok: false, code: "invalid_api_key", message: bad };
  } else {
    const saved = await loadConfig(provider);
    if (!saved) return { ok: false, code: "api_key_required", message: "Paste your API key first, then test it." };
    apiKey = saved.apiKey;
  }
  return testConnection({ provider, apiKey, model, device: { fetch: deviceFetch } });
}

/** What GET /api/ai/generate answers: whether a key is ready to use. */
export async function generateStatus() {
  const onDevice = await activeOnDeviceModel();
  if (onDevice) return { configured: true, provider: onDevice, model: onDevice };
  const active = (await readKeys()).find(key => key.active);
  return { configured: Boolean(active), provider: active?.provider ?? "", model: active?.model ?? "" };
}
