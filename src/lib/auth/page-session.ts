import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { AuthorizationError, requireActiveMember, requireCohortAdmin, requireSuperAdmin, requireUser } from "@/lib/auth/session";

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

export async function requireSuperAdminPage() {
  const user = await requireActiveMemberPage();
  try {
    return await requireSuperAdmin();
  } catch (error) {
    if (!(error instanceof AuthorizationError)) throw error;
    redirect(error.status === 401 ? "/" : user.status === "active" ? "/dashboard" : "/onboarding");
  }
}

export const requireCohortAdminPage = cache(async (cohortCode: string) => {
  await requireActiveMemberPage();
  try {
    const context = await requireCohortAdmin(cohortCode);
    return { ...context, groupId: String(context.cohort._id) };
  } catch (error) {
    if (!(error instanceof AuthorizationError)) throw error;
    if (error.status === 401) redirect("/");
    notFound();
  }
});
