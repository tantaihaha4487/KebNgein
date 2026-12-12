import { Suspense } from "react";
import type { Session } from "next-auth";
import { signOut } from "@/auth";
import { ReportCountsProvider } from "@/components/problem-reports/counts-provider";
import { getReportCounts } from "@/lib/problem-reports/service";
import { AdminShell } from "@/components/admin-shell/admin-shell";
import type { CohortSwitcherOption } from "@/components/nav/cohort-switcher";
import { FormFeedbackToast } from "@/components/providers/form-feedback-toast";
import { requireAnyAdmin } from "@/lib/auth/session";
import { AuthorizationError } from "@/lib/auth/authorization-error";
import { requireActiveMemberPage } from "@/lib/auth/page-session";
import { redirect } from "next/navigation";
import { getCohortById, formatCohortLabel, listCohorts } from "@/lib/cohorts";
import { dbConnect } from "@/lib/db/connect";
import { UserModel } from "@/lib/db/models";
import { getSettings } from "@/lib/settings/get-settings";
import { countOwnOpenPayments } from "@/lib/billing/own-open-payments";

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

  const [settings, cohortGroups, memberCohort, pendingUsers, reportCounts, ownOpenCount] = await Promise.all([
    getSettings(),
    user.isSuperAdmin ? listCohorts({ includeArchived: true }) : Promise.resolve([]),
    user.isGroupAdmin && user.groupId ? getCohortById(user.groupId) : Promise.resolve(null),
    user.isSuperAdmin ? UserModel.countDocuments({ status: "pending" }) : Promise.resolve(0),
    user.isSuperAdmin ? getReportCounts() : Promise.resolve(null),
    // null = not a student, so there is no member page to link to.
    user.groupId && user.studentRecordId
      ? countOwnOpenPayments({ userId: user.id, groupId: user.groupId })
      : Promise.resolve(null),
  ]);

  const cohorts: CohortSwitcherOption[] = cohortGroups.map((cohort) => ({
    cohortCode: cohort.cohortCode,
    label: formatCohortLabel(cohort, settings.currentAcademicYear),
    status: cohort.status,
  }));
  const groupCohort: CohortSwitcherOption | null = memberCohort
    ? {
        cohortCode: memberCohort.cohortCode,
        label: formatCohortLabel(memberCohort, settings.currentAcademicYear),
        status: memberCohort.status,
      }
    : null;

  async function signOutAction() {
    "use server";
    await signOut({ redirectTo: "/" });
  }

  const shell = (
    <AdminShell
      user={user}
      isSuperAdmin={user.isSuperAdmin}
      groupAdminCohortCode={memberCohort?.cohortCode ?? null}
      groupCohort={groupCohort}
      cohorts={cohorts}
      pendingUsers={pendingUsers}
      ownOpenCount={ownOpenCount}
      signOutAction={signOutAction}
    >
      {children}
    </AdminShell>
  );

  return (
    <>
      {reportCounts ? <ReportCountsProvider initial={reportCounts}>{shell}</ReportCountsProvider> : shell}
      {/* useSearchParams needs a Suspense boundary to keep the layout statically shaped. */}
      <Suspense fallback={null}>
        <FormFeedbackToast />
      </Suspense>
    </>
  );
}
