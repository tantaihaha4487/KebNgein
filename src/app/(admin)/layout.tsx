import { Suspense } from "react";
import type { Session } from "next-auth";
import { TopNav } from "@/components/nav/top-nav";
import type { CohortSwitcherOption } from "@/components/nav/cohort-switcher";
import { PageTransition } from "@/components/motion/page-transition";
import { FormFeedbackToast } from "@/components/providers/form-feedback-toast";
import { requireAnyAdmin } from "@/lib/auth/session";
import { AuthorizationError } from "@/lib/auth/authorization-error";
import { requireActiveMemberPage } from "@/lib/auth/page-session";
import { redirect } from "next/navigation";
import { getCohortById, formatCohortLabel, listCohorts } from "@/lib/cohorts";
import { dbConnect } from "@/lib/db/connect";
import { UserModel } from "@/lib/db/models";
import { getSettings } from "@/lib/settings/get-settings";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requireActiveMemberPage();
  let user: Session["user"];
  try {
    user = await requireAnyAdmin();
  } catch (error) {
    if (error instanceof AuthorizationError) redirect("/dashboard");
    throw error;
  }
  await dbConnect();

  const [settings, cohortGroups, memberCohort, pendingUsers] = await Promise.all([
    getSettings(),
    user.isSuperAdmin ? listCohorts({ includeArchived: true }) : Promise.resolve([]),
    user.isGroupAdmin && user.groupId ? getCohortById(user.groupId) : Promise.resolve(null),
    user.isSuperAdmin ? UserModel.countDocuments({ status: "pending" }) : Promise.resolve(0),
  ]);

  const cohorts: CohortSwitcherOption[] = cohortGroups.map((cohort) => ({
    cohortCode: cohort.cohortCode,
    label: formatCohortLabel(cohort, settings.currentAcademicYear),
    status: cohort.status,
  }));

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <TopNav
        title="KebNgein แอดมิน"
        user={user}
        homeHref="/admin"
        isSuperAdmin={user.isSuperAdmin}
        groupAdminCohortCode={memberCohort?.cohortCode ?? null}
        cohorts={cohorts}
        pendingUsers={pendingUsers}
      />
      <PageTransition>{children}</PageTransition>
      {/* useSearchParams needs a Suspense boundary to keep the layout statically shaped. */}
      <Suspense fallback={null}>
        <FormFeedbackToast />
      </Suspense>
    </div>
  );
}
