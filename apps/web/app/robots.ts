import type { MetadataRoute } from "next";

import { SITE_URL } from "@/lib/site";

// Every crawler is welcome, AI crawlers included: being found by search engines
// and AI assistants is the point. The JSON API is left out because it isn't a page.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/api/"] }],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
