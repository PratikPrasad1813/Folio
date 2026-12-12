import type { NextConfig } from "next";

/**
 * Desktop export mode (`npm run build:desktop` → `scripts/build-desktop.mjs`
 * sets NEXT_PUBLIC_DESKTOP_BUILD=1 and prunes web-only routes):
 *
 *   - `output: "export"` emits a fully static `out/` directory, which
 *     `tauri.conf.json` wires as `frontendDist` (window `url: "index.html"`).
 *     The desktop shell is served from local assets, so it boots with zero
 *     network involvement — the root cause of the offline white-screen.
 *   - `images.unoptimized` — no Next image optimizer in a static bundle.
 *   - Security headers move to the deployed web server (Next.js does not
 *     support custom headers with `output: "export"`).
 */

const isDesktopBuild = process.env.NEXT_PUBLIC_DESKTOP_BUILD === "1";

/**
 * Hosting:
 *   - Docker / your own server / any Node host: `output: "standalone"` (started with `npm start`).
 *   - Vercel: it builds and runs Next.js itself, so it needs no standalone output
 *     (`VERCEL=1` is set by Vercel during the build). See the Docs chapter “Hosting, reminders & releases”.
 */
const isVercel = process.env.VERCEL === "1";

/**
 * On Vercel the site's own address is known to the platform. If APP_URL and
 * NEXT_PUBLIC_APP_URL were not set, use it, so the sitemap, page metadata and
 * redirects still point at the right address. (Set APP_URL yourself for sign-in
 * with Google or GitHub: those providers need the exact address.)
 */
const vercelHost = process.env.VERCEL_ENV === "production" ? process.env.VERCEL_PROJECT_PRODUCTION_URL : process.env.VERCEL_URL;
const inferredAppUrl = isVercel && !process.env.APP_URL && !process.env.NEXT_PUBLIC_APP_URL && vercelHost ? `https://${vercelHost}` : "";

/**
 * Security headers for the website (they apply to every page and API response).
 *
 * Content-Security-Policy: Next.js puts small inline scripts and styles in each page, so scripts
 * and styles must allow 'unsafe-inline'. Everything else is locked down: no plugins, no other
 * site can frame Folio, no <base> hijacking, and the browser may only talk to Folio itself
 * (and to Cloudflare's Turnstile check on the sign-up page). Folio's own AI and Google calls are
 * made by the server, never by the browser, so they need no entry here.
 *
 * Strict-Transport-Security is sent only in production, and without "includeSubDomains" so that
 * a self-hosted copy on a sub-domain with no HTTPS of its own is never locked out.
 */
const isProduction = process.env.NODE_ENV === "production";
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isProduction ? "" : " 'unsafe-eval'"} https://challenges.cloudflare.com`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "media-src 'self' blob:",
  `connect-src 'self'${isProduction ? "" : " ws: wss:"} https://challenges.cloudflare.com`,
  "frame-src 'self' https://challenges.cloudflare.com",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(isProduction ? ["upgrade-insecure-requests"] : []),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), interest-cohort=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ...(isProduction ? [{ key: "Strict-Transport-Security", value: "max-age=31536000" }] : []),
];

const nextConfig: NextConfig = {
  devIndicators: false,
  poweredByHeader: false,
  ...(isDesktopBuild
    ? {
        output: "export" as const,
        images: { unoptimized: true },
      }
    : {
        ...(isVercel ? {} : { output: "standalone" as const }),
        ...(inferredAppUrl ? { env: { NEXT_PUBLIC_APP_URL: inferredAppUrl } } : {}),
        // The database migration files are read at run time, so they must ship with the server code.
        outputFileTracingIncludes: { "/*": ["./drizzle/**/*"] },
        async headers() {
          return [
            { source: "/api/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }, { key: "Cache-Control", value: "private, no-store" }] },
            { source: "/:path*", headers: securityHeaders },
          ];
        },
      }),
};

export default nextConfig;
