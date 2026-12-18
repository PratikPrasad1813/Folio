"use client";

/**
 * What a local user's computer provides for Folio AI: a way to reach an AI provider directly, and a safe place
 * for the API key. Nothing here talks to Folio's server.
 */
import { invoke } from "@tauri-apps/api/core";
import type { BYOKProviderId } from "@/lib/folio-ai/provider-catalog";

type PluginFetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
let pluginFetch: Promise<PluginFetch> | null = null;

/** The desktop app's own network call. It is made by the app itself, so it needs no CORS and may only reach the AI providers the app lists. */
function loadPluginFetch(): Promise<PluginFetch> {
  pluginFetch ??= import("@tauri-apps/plugin-http").then(module => module.fetch as PluginFetch);
  return pluginFetch;
}

function aborted(signal: AbortSignal | null | undefined): DOMException {
  return new DOMException(typeof signal?.reason === "string" ? signal.reason : "The request was cancelled.", "AbortError");
}

function onThisComputer(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
  } catch {
    return false;
  }
}

/**
 * A `fetch` that goes from this computer straight to the AI provider. Stopping a reply stops the request, and
 * the app's cancel message is turned into the usual "aborted" error so a stopped reply is never shown as a failure.
 */
export const deviceFetch: typeof fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const signal = init?.signal ?? (typeof input === "object" && !(input instanceof URL) ? input.signal : undefined);
  if (signal?.aborted) throw aborted(signal);
  const send = await loadPluginFetch();
  const headers = new Headers(init?.headers ?? (typeof input === "object" && !(input instanceof URL) ? input.headers : undefined));
  // Ollama and LM Studio turn away requests that name an origin they do not know. An empty one is simply left out.
  if (onThisComputer(url) && !headers.has("origin")) headers.set("Origin", "");
  try {
    return await send(input, { ...init, headers });
  } catch (error) {
    if (signal?.aborted || /cancelled|canceled/i.test(String(error))) throw aborted(signal);
    throw error;
  }
};

/** Where a saved key is kept: the operating system's password store, or (where there is none) a private file. */
export type KeyStorage = "keychain" | "file";

interface StoredSecret { value: string; storage: KeyStorage }

/** A message from the app's own key commands, in plain words. */
function plain(error: unknown): Error {
  return new Error(typeof error === "string" && error ? error : "Folio could not reach the password store on this computer.");
}

export async function saveDeviceKey(provider: BYOKProviderId, key: string): Promise<KeyStorage> {
  try {
    return (await invoke<string>("ai_secret_set", { name: provider, value: key })) as KeyStorage;
  } catch (error) {
    throw plain(error);
  }
}

export async function loadDeviceKey(provider: BYOKProviderId): Promise<StoredSecret | null> {
  try {
    return await invoke<StoredSecret | null>("ai_secret_get", { name: provider });
  } catch (error) {
    throw plain(error);
  }
}

/**
 * `inStore` says the app put this key in the computer's password store. Then a store that cannot be reached
 * counts as a failure instead of "nothing to remove", because the key may still be in it.
 */
export async function deleteDeviceKey(provider: string, inStore = false): Promise<void> {
  try {
    await invoke("ai_secret_delete", { name: provider, inStore });
  } catch (error) {
    throw plain(error);
  }
}
