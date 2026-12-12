import type { NextAuthConfig } from "next-auth";
import { publicUrl } from "@/lib/http/public-url";
import { PUBLIC_LINK_PREVIEW_IMAGE_PATH } from "@/lib/security/bot-guard";

/**
 * Edge/middleware-safe subset of the Auth.js config: no Mongoose access here.
 * Used by middleware.ts for coarse UX redirects based on JWT claims only.
 * Real authorization always happens server-side via requireAnyAdmin()/requireActiveMember()
 * (src/lib/auth/session.ts) — this config never grants access by itself.
 */
export const authConfig = {
  pages: {
    signIn: "/",
    error: "/auth/error",
  },
  session: {
    strategy: "jwt",
    maxAge: 12 * 60 * 60, // 12h — bounds staleness of role/status claims after admin changes
  },
  providers: [],
  callbacks: {
    // Token -> session.user field copy. This only reads JWT claims already on
    // the token (no DB access), so it's safe to run in middleware's edge
    // instance too — auth.ts spreads these callbacks in and does NOT redefine
    // `session`, so this is the single source of truth for both.
    session({ session, token }) {
      if (token.uid) {
        session.user.id = token.uid as string;
        session.user.isSuperAdmin = Boolean(token.isSuperAdmin);
        session.user.isGroupAdmin = Boolean(token.isGroupAdmin);
        session.user.groupId = (token.groupId as string | null) ?? null;
        session.user.role = session.user.isSuperAdmin || session.user.isGroupAdmin ? "admin" : "member";
        session.user.status = token.status as typeof session.user.status;
        session.user.studentRecordId = (token.studentRecordId as string | null) ?? null;
      }
      return session;
    },
    authorized({ auth, request }) {
      const isLoggedIn = !!auth?.user;
      const { pathname } = request.nextUrl;

      const isPublic =
        pathname === "/" ||
        pathname === PUBLIC_LINK_PREVIEW_IMAGE_PATH ||
        pathname.startsWith("/auth/") ||
        pathname.startsWith("/api/auth/") ||
        // Authorized by its own signature: opened from a browser that has no session.
        pathname.startsWith("/api/qr/") ||
        pathname.startsWith("/api/cron/");

      if (isPublic) return true;
      if (!isLoggedIn) return false;

      const status = auth.user.status;
      const role = auth.user.role;

      // /api/onboarding/* is exempted alongside /onboarding: these routes are
      // exactly what performs the onboarding/pending/rejected -> active
      // transition, so they must stay reachable in every non-active status.
      if (pathname.startsWith("/onboarding") || pathname.startsWith("/api/onboarding")) {
        return true;
      }

      if (status !== "active") {
        const destination =
          status === "rejected"
            ? "/onboarding/rejected"
            : status === "pending"
              ? "/onboarding/pending"
              : status === "disabled"
                ? "/onboarding/disabled"
                : "/onboarding";
        return Response.redirect(publicUrl(destination, request));
      }

      if (pathname.startsWith("/admin") && role !== "admin") {
        return Response.redirect(publicUrl("/dashboard", request));
      }

      return true;
    },
  },
} satisfies NextAuthConfig;

export default authConfig;
