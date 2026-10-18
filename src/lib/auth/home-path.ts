import type { Session } from "next-auth";

/** Where a signed-in user belongs for their current status and role. */
export function homePathFor(user: Pick<Session["user"], "status" | "role">): string {
  switch (user.status) {
    case "active":
      return user.role === "admin" ? "/admin" : "/dashboard";
    case "pending":
      return "/onboarding/pending";
    case "rejected":
      return "/onboarding/rejected";
    case "disabled":
      return "/onboarding/disabled";
    default:
      return "/onboarding";
  }
}

/**
 * Server components redirect an active user through /api/auth/refresh, which rewrites
 * the session cookie first; otherwise middleware, still reading the stale cookie,
 * would send them straight back. See that route for the full reasoning.
 */
export const ACTIVE_HOME_REDIRECT = "/api/auth/refresh";
