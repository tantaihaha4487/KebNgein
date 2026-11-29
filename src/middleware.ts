import NextAuth from "next-auth";
import { NextRequest, NextResponse, type NextFetchEvent, type NextMiddleware } from "next/server";
import { authConfig } from "@/lib/auth/auth.config";
import { publicUrl } from "@/lib/http/public-url";
import { BOT_BLOCK_RESPONSE_HEADERS, shouldBlockCrawlerRequest } from "@/lib/security/bot-guard";

// Edge-safe (JWT-claims-only, no Mongoose). This is UX routing, NOT the security
// boundary — every server component/route handler still calls
// requireAnyAdmin()/requireActiveMember() from src/lib/auth/session.ts.
const { auth } = NextAuth(authConfig);
const authMiddleware = auth as unknown as NextMiddleware;

export function middleware(request: NextRequest, event: NextFetchEvent) {
  const { pathname, search } = request.nextUrl;

  // Allow internal cron calls (guarded by CRON_SECRET), let crawlers read /robots.txt
  // via the matcher exclusion below, and let Google Search crawlers read / so they
  // observe HTTP 200 + X-Robots-Tag: noindex while blocking all internal paths/APIs.
  if (!pathname.startsWith("/api/cron/")) {
    const userAgent = request.headers.get("user-agent");
    if (shouldBlockCrawlerRequest(userAgent, pathname)) {
      return new NextResponse("Access Denied", {
        status: 403,
        headers: BOT_BLOCK_RESPONSE_HEADERS,
      });
    }
  }

  // Next.js builds request.url / request.nextUrl from HOSTNAME (0.0.0.0 in containers).
  // Rewriting the request origin here keeps Auth.js default redirects off 0.0.0.0 even
  // if AUTH_URL is unset or unresolvable in Edge middleware.
  const effectiveRequest =
    request.nextUrl.hostname === "0.0.0.0"
      ? new NextRequest(publicUrl(`${pathname}${search}`, request), request)
      : request;

  return authMiddleware(effectiveRequest, event);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|robots.txt|manifest.webmanifest|icon.png|apple-icon.png|icons/|fonts/).*)",
  ],
};
