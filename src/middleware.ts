import NextAuth from "next-auth";
import { NextResponse, type NextFetchEvent, type NextMiddleware, type NextRequest } from "next/server";
import { authConfig } from "@/lib/auth/auth.config";
import { BOT_BLOCK_RESPONSE_HEADERS, isBlockedCrawlerUserAgent } from "@/lib/security/bot-guard";

// Edge-safe (JWT-claims-only, no Mongoose). This is UX routing, NOT the security
// boundary — every server component/route handler still calls
// requireAnyAdmin()/requireActiveMember() from src/lib/auth/session.ts.
const { auth } = NextAuth(authConfig);
const authMiddleware = auth as unknown as NextMiddleware;

export function middleware(request: NextRequest, event: NextFetchEvent) {
  const { pathname } = request.nextUrl;

  // Allow internal cron calls (guarded by CRON_SECRET and blocked 404 at Nginx).
  // /robots.txt is already excluded by the matcher so crawlers can read Disallow: /.
  if (!pathname.startsWith("/api/cron/")) {
    const userAgent = request.headers.get("user-agent");
    if (isBlockedCrawlerUserAgent(userAgent)) {
      return new NextResponse("Access Denied", {
        status: 403,
        headers: BOT_BLOCK_RESPONSE_HEADERS,
      });
    }
  }

  return authMiddleware(request, event);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|robots.txt|manifest.webmanifest|icon.png|apple-icon.png|icons/).*)",
  ],
};
