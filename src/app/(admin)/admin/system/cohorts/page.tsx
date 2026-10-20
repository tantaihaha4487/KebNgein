import { requireSuperAdminPage } from "@/lib/auth/page-session";
import { CohortManager, type CohortAdminRow } from "@/components/system/cohort-manager";
import { SystemNavigation } from "@/components/system/system-navigation";
import { dbConnect } from "@/lib/db/connect";
import { CohortGroupModel, UserModel } from "@/lib/db/models";
import { getSettings } from "@/lib/settings/get-settings";

export default async function SystemCohortsPage() {
  await requireSuperAdminPage();
  await dbConnect();
  const [cohorts, settings] = await Promise.all([
    CohortGroupModel.find({}).sort({ cohortCode: 1 }).lean(),
    getSettings(),
  ]);
  const rows: CohortAdminRow[] = await Promise.all(cohorts.map(async (cohort) => {
    const [members, groupAdmins] = await Promise.all([
      UserModel.countDocuments({ groupId: cohort._id, status: "active", studentRecordId: { $ne: null } }),
      UserModel.countDocuments({ groupId: cohort._id, status: "active", isGroupAdmin: true }),
    ]);
    return { id: String(cohort._id), cohortCode: cohort.cohortCode, nickname: cohort.nickname ?? null, status: cohort.status, members, groupAdmins };
  }));
  return <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8">
    <header className="flex flex-col gap-1"><h1 className="font-heading text-h2 text-foreground">จัดการรุ่น</h1><p className="text-body-sm text-subtle-foreground">สร้าง เปลี่ยนชื่อ และจัดการสถานะรุ่นนักศึกษา</p></header>
    <SystemNavigation activePath="/admin/system/cohorts" />
    <CohortManager cohorts={rows} academicYear={settings.currentAcademicYear} />
  </main>;
}
