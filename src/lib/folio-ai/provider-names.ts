import { BYOK_PROVIDERS, CLOUD_PROVIDER_IDS, LOCAL_PROVIDER_IDS } from "@/lib/folio-ai/provider-catalog";

/**
 * Plain-English lists of provider names for the pages that talk about them (the landing page, the
 * terms, the privacy policy, the docs). They come from the provider catalog, so adding a provider
 * there updates every page and nobody has to remember to edit the words.
 */
export function joinWords(words: string[]): string {
  return words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

export const CLOUD_PROVIDER_COUNT = CLOUD_PROVIDER_IDS.length;
export const CLOUD_PROVIDER_NAMES = joinWords(CLOUD_PROVIDER_IDS.map((id) => BYOK_PROVIDERS[id].shortLabel));
export const LOCAL_PROVIDER_NAMES = joinWords(LOCAL_PROVIDER_IDS.map((id) => BYOK_PROVIDERS[id].shortLabel));
