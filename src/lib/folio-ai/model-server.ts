/**
 * Server side: adds what the chosen model can do to the saved-key status, so the
 * chat knows which options to show without asking the provider.
 */
import type { KeyStatus } from "@/lib/folio-ai/key-store";
import { describeModel, loadDirectory } from "@/lib/folio-ai/model-directory";

/** A server owner can point this at their own copy, or set "off" to make no such request. */
export function modelDirectoryUrl(): string | undefined {
  return process.env.FOLIO_MODEL_DIRECTORY_URL?.trim() || undefined;
}

export async function withModelInfo(status: KeyStatus) {
  if (!status.active) return status;
  const directory = await loadDirectory({ url: modelDirectoryUrl() });
  const { provider, model } = status.active;
  return { ...status, active: { ...status.active, info: describeModel(directory, provider, model) } };
}
