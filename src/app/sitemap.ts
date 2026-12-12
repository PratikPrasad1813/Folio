import type { MetadataRoute } from "next";
export default function sitemap(): MetadataRoute.Sitemap {
  const base = (process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/$/, "");
  return [
    "",
    "/privacy",
    "/terms",
    "/docs",
    "/docs/architecture",
    "/docs/database",
    "/docs/security",
    "/docs/productivity",
    "/docs/calendar-sync",
    "/docs/ai",
    "/docs/desktop",
    "/docs/operations",
    "/download",
  ].map(path => ({ url: `${base}${path}`, changeFrequency: "monthly", priority: path ? (path.startsWith("/docs") ? 0.6 : 0.4) : 1 }));
}
