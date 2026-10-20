import { requireSuperAdminPage } from "@/lib/auth/page-session";
import { AcademicYearManager } from "@/components/system/academic-year-manager";
import { getSettings } from "@/lib/settings/get-settings";
import { AdminPage } from "@/components/admin-ui/admin-page";
import { AdminPageHeader } from "@/components/admin-ui/page-header";

export default async function SystemAcademicYearPage() {
  await requireSuperAdminPage();
  const settings = await getSettings();
  return <AdminPage width="form">
    <AdminPageHeader scope={{ kind: "system" }} title="ปีการศึกษา" description="เปลี่ยนปีเพื่อคำนวณชั้นปีใหม่ของทุกรุ่นที่เปิดใช้งาน" />
    <AcademicYearManager currentYear={settings.currentAcademicYear} />
  </AdminPage>;
}
