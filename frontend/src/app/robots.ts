import type { MetadataRoute } from "next";

import { SITE } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/demo", "/signup", "/login", "/privacy", "/terms", "/data-deletion"],
        // Logged-in app screens carry no public content.
        disallow: [
          "/dashboard", "/inbox", "/history", "/contacts", "/lead-sources", "/campaigns", "/templates",
          "/chatbot", "/ai-chatbot", "/flows", "/catalogue", "/analytics", "/agents",
          "/sub-admins", "/team", "/billing", "/settings", "/superadmin",
        ],
      },
    ],
    sitemap: `${SITE.url}/sitemap.xml`,
    host: SITE.url,
  };
}
