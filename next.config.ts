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
 * Content-Security-Policy, shipped in two layers:
 *
 *   1. ENFORCING — only the directives that cannot break the app: clickjacking
 *      protection (frame-ancestors / X-Frame-Options), base-uri and form-action
 *      hardening, and no plugins.
 *   2. REPORT-ONLY — the full policy (default-src, script-src, img-src, …).
 *      It never blocks anything on its own, so it is safe to ship on day one;
 *      violations POST to /api/csp-report. Promote directives to the enforcing
 *      header one at a time once the report endpoint shows zero violations.
 */
const CSP_ENFORCING = [
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "object-src 'none'",
  "form-action 'self'",
].join("; ");

const CSP_REPORT_ONLY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  // `ws:` is development-only: next dev's hot-reload socket is ws:// on the
  // same host, which 'self' (scheme-strict) does not cover — without it every
  // HMR reconnect posts a report. Production policies keep connect-src 'self'.
  `connect-src 'self'${process.env.NODE_ENV === "development" ? " ws:" : ""}`,
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  "frame-src 'none'",
  "manifest-src 'self'",
  "report-uri /api/csp-report",
].join("; ");

const SECURITY_HEADERS = [
  { key: "Content-Security-Policy", value: CSP_ENFORCING },
  { key: "Content-Security-Policy-Report-Only", value: CSP_REPORT_ONLY },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: [
      "accelerometer=()",
      "autoplay=(self)",
      "battery=()",
      "camera=()",
      "display-capture=()",
      "encrypted-media=()",
      "fullscreen=(self)",
      "geolocation=()",
      "gyroscope=()",
      "magnetometer=()",
      "microphone=()",
      "midi=()",
      "payment=()",
      "usb=()",
      "xr-spatial-tracking=()",
    ].join(", "),
  },
];

const nextConfig: NextConfig = {
  typescript: {
    // V3.0: type errors fail the build. A silent ignoreBuildErrors lets a
    // broken type ship to production unnoticed. (Linting is the separate
    // `npm run lint` CI step — Next 16 no longer accepts an eslint key here.)
    ignoreBuildErrors: false,
  },
  devIndicators: false,
  // Dev-only: Next 16 rejects HMR WebSocket upgrades whose Origin host isn't
  // allowlisted (403 → browser "ERR_INVALID_HTTP_RESPONSE", dead hot-reload).
  // Entries are HOSTNAMES (Next parses the Origin header to a hostname before
  // matching); localhost is implicit. `ALLOWED_DEV_ORIGINS` (comma-separated
  // hostnames, e.g. a preview/proxy host) extends this per environment.
  allowedDevOrigins: [
    "127.0.0.1",
    ...(process.env.ALLOWED_DEV_ORIGINS ?? "")
      .split(",")
      .map(origin => origin.trim())
      .filter(Boolean),
  ],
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
            { source: "/api/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }, { key: "Cache-Control", value: "private, no-store" }, ...SECURITY_HEADERS] },
            { source: "/:path*", headers: SECURITY_HEADERS },
          ];
        },
      }),
};

export default nextConfig;
