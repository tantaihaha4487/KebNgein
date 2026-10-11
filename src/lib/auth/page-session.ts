import { redirect } from "next/navigation";
import { AuthorizationError, requireActiveMember, requireAdmin, requireUser } from "@/lib/auth/session";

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
    return await requireAdmin();
  } catch (error) {
    if (!(error instanceof AuthorizationError)) throw error;
    redirect(error.status === 401 ? "/" : user.status === "active" ? "/dashboard" : "/onboarding");
  }
}
