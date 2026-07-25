import { cache } from "react";
import { auth } from "@/auth";
import type { Session } from "next-auth";
import { dbConnect } from "@/lib/db/connect";
import { UserModel } from "@/lib/db/models";

export class AuthorizationError extends Error {
  constructor(
    message: string,
    public status: 401 | 403 = 401
  ) {
    super(message);
    this.name = "AuthorizationError";
  }
}

/** Any signed-in user, regardless of onboarding/role status. */
export async function requireUser(): Promise<Session["user"]> {
  const session = await auth();
  if (!session?.user) throw new AuthorizationError("ต้องเข้าสู่ระบบก่อน", 401);
  return session.user;
}

/** Signed-in, active, linked member (or admin). Onboarding/pending/rejected/disabled are rejected. */
export async function requireActiveMember(): Promise<Session["user"]> {
  const user = await requireUser();
  if (user.status !== "active") {
    throw new AuthorizationError("บัญชีของคุณกำลังรอแอดมินตรวจสอบ", 403);
  }
  return user;
}

/**
 * Re-reads role/status from the database instead of trusting the JWT.
 *
 * The session strategy is JWT with a 12-hour `maxAge` and the `jwt` callback only hits the DB on
 * sign-in or an explicit `update()` (see AGENTS.md), so `session.user.role` is a snapshot that can
 * be up to 12 hours stale. Demote an admin and they keep every admin power until their token
 * expires — including downloading any member's slip, since that route authorizes on the same
 * claim. One indexed lookup of two fields is the right price to close that.
 *
 * `cache()` dedupes within a single render, so a layout and the page it wraps share one read.
 */
export const isActiveAdmin = cache(async (userId: string): Promise<boolean> => {
  await dbConnect();
  const fresh = await UserModel.findById(userId, { role: 1, status: 1 }).lean();
  return fresh?.status === "active" && fresh.role === "admin";
});

/**
 * Signed-in, active, admin-role user. This — not middleware — is the real authorization boundary.
 *
 * Deliberately asymmetric with `requireActiveMember()`, which stays JWT-only: a stale *member*
 * claim means someone sees their own data for a few more hours, while a stale *admin* claim means
 * they retain power over everyone else's. Only the second is worth a database round-trip on every
 * request. Member staleness is picked up for free on the money-mutating routes, which already load
 * the user row.
 */
export async function requireAdmin(): Promise<Session["user"]> {
  const user = await requireUser();
  if (!(await isActiveAdmin(user.id))) {
    throw new AuthorizationError("ต้องเป็นแอดมินเท่านั้น", 403);
  }
  // The claims may be stale in the other direction too (promoted since sign-in), so report what
  // the database just confirmed rather than what the token said.
  return { ...user, role: "admin", status: "active" };
}
