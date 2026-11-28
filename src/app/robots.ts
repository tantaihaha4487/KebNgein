import type { MetadataRoute } from "next";
import { EXPLICIT_DISALLOWED_BOTS, GOOGLE_SEARCH_CRAWLERS } from "@/lib/security/bot-guard";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        disallow: "/",
      },
      ...GOOGLE_SEARCH_CRAWLERS.map((userAgent) => ({
        userAgent,
        allow: "/$",
        disallow: "/",
      })),
      ...EXPLICIT_DISALLOWED_BOTS.map((userAgent) => ({
        userAgent,
        disallow: "/",
      })),
    ],
  };
}
