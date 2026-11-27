import type { MetadataRoute } from "next";
import { EXPLICIT_DISALLOWED_BOTS } from "@/lib/security/bot-guard";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        disallow: "/",
      },
      ...EXPLICIT_DISALLOWED_BOTS.map((userAgent) => ({
        userAgent,
        disallow: "/",
      })),
    ],
  };
}
