import { requireSuperAdminPage } from "@/lib/auth/page-session";
import { AdminsManager, type AdminCohort, type SuperAdminRow } from "@/components/system/admins-manager";
import { listSuperAdmins } from "@/lib/admin-roles";
import { listCohorts } from "@/lib/cohorts";
import { SystemNavigation } from "@/components/system/system-navigation";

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
  return <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8">
    <header className="flex flex-col gap-1"><h1 className="font-heading text-h2 text-foreground">จัดการผู้ดูแล</h1><p className="text-body-sm text-subtle-foreground">แต่งตั้งผู้ดูแลระบบและผู้ดูแลประจำรุ่น</p></header>
    <SystemNavigation activePath="/admin/system/admins" />
    <AdminsManager superAdmins={superRows} cohorts={cohortRows} currentUserId={currentUser.id} />
  </main>;
}
