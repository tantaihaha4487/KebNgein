import type { Metadata } from "next";
import { requireSuperAdminPage } from "@/lib/auth/page-session";
import { AdminsManager, type AdminCohort, type SuperAdminRow } from "@/components/system/admins-manager";
import { listSuperAdmins } from "@/lib/admin-roles";
import { listCohorts } from "@/lib/cohorts";
import { AdminPage } from "@/components/admin-ui/admin-page";
import { AdminPageHeader } from "@/components/admin-ui/page-header";

export const metadata: Metadata = {
  title: "จัดการผู้ดูแล",
};

export default async function SystemAdminsPage() {
  const currentUser = await requireSuperAdminPage();
  const [superAdmins, cohorts] = await Promise.all([listSuperAdmins(), listCohorts({ includeArchived: true })]);
  const superRows: SuperAdminRow[] = superAdmins.map((user) => ({
    id: String(user._id), name: user.name, email: user.email, status: user.status,
    superAdminSource: user.superAdminSource ?? null,
  }));
  const cohortRows: AdminCohort[] = cohorts.map((cohort) => ({
    id: String(cohort._id), cohortCode: cohort.cohortCode, nickname: cohort.nickname ?? null, status: cohort.status,
  }));
  return <AdminPage>
    <AdminPageHeader scope={{ kind: "system" }} title="จัดการผู้ดูแล" />
    <AdminsManager superAdmins={superRows} cohorts={cohortRows} currentUserId={currentUser.id} />
  </AdminPage>;
}
