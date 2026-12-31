import type { MetadataRoute } from "next";

import { DOCS_PAGES } from "@/lib/docs-nav";
import { SITE_URL } from "@/lib/site";

// Pages that say what ValidationRoom is and how to use it, plus the two public
// passports that show it working. Receipt pages are many and short-lived, so
// they're reachable from the passports rather than listed here.
const PAGES: { path: string; priority: number }[] = [
  { path: "/", priority: 1 },
  { path: "/docs", priority: 0.9 },
  ...DOCS_PAGES.filter((page) => page.href !== "/docs" && page.source !== undefined).map((page) => ({
    path: page.href,
    priority: 0.6,
  })),
  { path: "/pqc", priority: 0.8 },
  { path: "/verify", priority: 0.6 },
  { path: "/trust", priority: 0.7 },
  { path: "/accuracy", priority: 0.7 },
  { path: "/plugins", priority: 0.6 },
  { path: "/docs/demo", priority: 0.6 },
  { path: "/docs/questions", priority: 0.6 },
  { path: "/docs/plugin-sdk", priority: 0.5 },
  { path: "/docs/threat-model", priority: 0.5 },
  { path: "/spec", priority: 0.5 },
  { path: "/p/reynolds-uk/validationroom", priority: 0.5 },
  { path: "/p/reynolds-uk/validationroom-example", priority: 0.5 },
  { path: "/legal", priority: 0.2 },
];

export default function sitemap(): MetadataRoute.Sitemap {
  return PAGES.map(({ path, priority }) => ({
    url: `${SITE_URL}${path === "/" ? "" : path}`,
    changeFrequency: "weekly" as const,
    priority,
  }));
}
