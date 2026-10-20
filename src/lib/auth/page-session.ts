import { notFound, redirect } from "next/navigation";
import { AuthorizationError, requireActiveMember, requireAnyAdmin, requireCohortAdmin, requireSuperAdmin, requireUser } from "@/lib/auth/session";
import { resolveLegacyAdminCohort } from "@/lib/auth/legacy-cohort";

export async function requireActiveMemberPage() {
  try {
    return await requireActiveMember();
  } catch (error) {
    if (!(error instanceof AuthorizationError)) throw error;
    if (error.status === 401) redirect("/");
    const user = await requireUser();
    const destinations = {
      onboarding: "/onboarding", pending: "/onboarding/pending",
      rejected: "/onboarding/rejected", disabled: "/onboarding/disabled",
      active: "/dashboard",
    };
    redirect(destinations[user.status]);
  }
}

export async function requireAdminPage() {
  // Every data-loading page calls this itself: a reused layout is not a guard.
  const user = await requireActiveMemberPage();
  try {
    return await requireAnyAdmin();
  } catch (error) {
    if (!(error instanceof AuthorizationError)) throw error;
    redirect(error.status === 401 ? "/" : user.status === "active" ? "/dashboard" : "/onboarding");
  }
}

export async function requireSuperAdminPage() {
  const user = await requireActiveMemberPage();
  try {
    return await requireSuperAdmin();
  } catch (error) {
    if (!(error instanceof AuthorizationError)) throw error;
    redirect(error.status === 401 ? "/" : user.status === "active" ? "/dashboard" : "/onboarding");
  }
}

export async function requireCohortAdminPage(cohortCode: string) {
  await requireActiveMemberPage();
  try {
    return await requireCohortAdmin(cohortCode);
  } catch (error) {
    if (!(error instanceof AuthorizationError)) throw error;
    if (error.status === 401) redirect("/");
    notFound();
  }
}

export async function requireLegacyAdminCohortPage() {
  const user = await requireAdminPage();
  const cohort = await resolveLegacyAdminCohort(user);
  return { user, cohort, groupId: String(cohort._id) };
}
