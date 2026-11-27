import type { Metadata } from "next";
import { requireSuperAdminPage } from "@/lib/auth/page-session";
import { CohortManager, type CohortAdminRow } from "@/components/system/cohort-manager";
import { dbConnect } from "@/lib/db/connect";
import { CohortGroupModel, UserModel } from "@/lib/db/models";
import { getSettings } from "@/lib/settings/get-settings";
import { AdminPage } from "@/components/admin-ui/admin-page";
import { AdminPageHeader } from "@/components/admin-ui/page-header";

export const metadata: Metadata = {
  title: "จัดการรุ่น",
};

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
  return <AdminPage>
    <AdminPageHeader scope={{ kind: "system" }} title="จัดการรุ่น" />
    <CohortManager cohorts={rows} academicYear={settings.currentAcademicYear} />
  </AdminPage>;
}
