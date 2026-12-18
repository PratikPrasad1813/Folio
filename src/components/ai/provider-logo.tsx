import { BYOK_PROVIDERS, type BYOKProviderId } from "@/lib/folio-ai/provider-catalog";

/**
 * A provider's logo on a small white tile, so dark marks stay readable in the dark
 * theme. Decorative: the provider's name is always written next to it.
 */
export function ProviderLogo({ provider, size = 20 }: { provider: BYOKProviderId; size?: number }) {
  return (
    <span className="provider-logo" style={{ width: size, height: size }} aria-hidden="true">
      {/* Plain <img>: a tiny local SVG, also inside the desktop app's static build. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/providers/${BYOK_PROVIDERS[provider].logo}.svg`} alt="" width={size} height={size} />
    </span>
  );
}
