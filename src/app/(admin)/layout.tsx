import { Suspense } from "react";
import type { Session } from "next-auth";
import { signOut } from "@/auth";
import { AdminShell } from "@/components/admin-shell/admin-shell";
import type { CohortSwitcherOption } from "@/components/nav/cohort-switcher";
import { FormFeedbackToast } from "@/components/providers/form-feedback-toast";
import { requireAnyAdmin } from "@/lib/auth/session";
import { AuthorizationError } from "@/lib/auth/authorization-error";
import { requireActiveMemberPage } from "@/lib/auth/page-session";
import { redirect } from "next/navigation";
import { getCohortById, formatCohortLabel, listCohorts } from "@/lib/cohorts";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel, UserModel } from "@/lib/db/models";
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

  const [settings, cohortGroups, memberCohort, pendingUsers, pendingSlipReviews] = await Promise.all([
    getSettings(),
    user.isSuperAdmin ? listCohorts({ includeArchived: true }) : Promise.resolve([]),
    user.isGroupAdmin && user.groupId ? getCohortById(user.groupId) : Promise.resolve(null),
    user.isSuperAdmin ? UserModel.countDocuments({ status: "pending" }) : Promise.resolve(0),
    user.isGroupAdmin && user.groupId ? getPendingSlipCount(user.groupId) : Promise.resolve(0),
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

  return (
    <>
      <AdminShell
        user={user}
        isSuperAdmin={user.isSuperAdmin}
        groupAdminCohortCode={memberCohort?.cohortCode ?? null}
        groupCohort={groupCohort}
        cohorts={cohorts}
        pendingUsers={pendingUsers}
        pendingSlipReviews={pendingSlipReviews}
        signOutAction={signOutAction}
      >
        {children}
      </AdminShell>
      {/* useSearchParams needs a Suspense boundary to keep the layout statically shaped. */}
      <Suspense fallback={null}>
        <FormFeedbackToast />
      </Suspense>
    </>
  );
}

async function getPendingSlipCount(groupId: string): Promise<number> {
  const cancelledCollections = await CollectionModel.find(
    { groupId, status: "cancelled" },
    { _id: 1 },
  ).lean();
  return PaymentModel.countDocuments({
    groupId,
    status: "pending_review",
    collectionId: { $nin: cancelledCollections.map((collection) => collection._id) },
  });
}
