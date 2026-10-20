import { cache } from "react";
import { auth } from "@/auth";
import type { Session } from "next-auth";
import { getCurrentUser, resolveCurrentSessionUser } from "@/lib/auth/current-user";
import { AuthorizationError } from "@/lib/auth/authorization-error";
import { getCohortByCode } from "@/lib/cohorts";
import type { CohortView } from "@/lib/cohorts";
import { assertCohortAdminAccess } from "@/lib/auth/cohort-authorization";
export { AuthorizationError } from "@/lib/auth/authorization-error";

/** Any signed-in user, regardless of onboarding/role status. */
export async function requireUser(): Promise<Session["user"]> {
  const session = await auth();
  if (!session?.user) throw new AuthorizationError("ต้องเข้าสู่ระบบก่อน", 401);
  return resolveCurrentSessionUser(session.user);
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
 * Re-reads authority from the database. Session maxAge is an idle lifetime;
 * renewed JWT cookies must not extend revoked permissions.
 */
export const isActiveAdmin = cache(async (userId: string): Promise<boolean> => {
  const fresh = await getCurrentUser(userId);
  return fresh?.status === "active" && Boolean(fresh.isSuperAdmin || fresh.isGroupAdmin);
});

/**
 * Signed-in, active, admin-role user. This — not middleware — is the real authorization boundary.
 *
 * Both member and admin guards use live authority, including shared treasury reads.
 */
export async function requireAnyAdmin(): Promise<Session["user"]> {
  const user = await requireUser();
  if (user.status !== "active" || (!user.isSuperAdmin && !user.isGroupAdmin)) {
    throw new AuthorizationError("ต้องเป็นแอดมินเท่านั้น", 403);
  }
  return user;
}

export async function requireSuperAdmin(): Promise<Session["user"]> {
  const user = await requireUser();
  if (user.status !== "active" || !user.isSuperAdmin) {
    throw new AuthorizationError("ต้องเป็น Super admin เท่านั้น", 403);
  }
  return user;
}

export async function requireCohortAdmin(
  cohortCode: string
): Promise<{ user: Session["user"]; cohort: CohortView }> {
  const user = await requireUser();
  const cohort = await getCohortByCode(cohortCode);
  assertCohortAdminAccess(user, cohort);
  return { user, cohort };
}

/** Shared live-claim decision for cohort guards; denial intentionally looks like not-found. */
export { assertCohortAdminAccess } from "@/lib/auth/cohort-authorization";

/** @deprecated Transitional alias for legacy routes; remove in phase 1. */
// TODO(phase1): remove
export async function requireAdmin(): Promise<Session["user"]> {
  return requireAnyAdmin();
}
