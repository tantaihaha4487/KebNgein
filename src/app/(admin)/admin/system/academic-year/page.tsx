import { requireSuperAdminPage } from "@/lib/auth/page-session";
import { AcademicYearManager } from "@/components/system/academic-year-manager";
import { SystemNavigation } from "@/components/system/system-navigation";
import { getSettings } from "@/lib/settings/get-settings";

export default async function SystemAcademicYearPage() {
  await requireSuperAdminPage();
  const settings = await getSettings();
  return <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8">
    <header className="flex flex-col gap-1"><h1 className="font-heading text-h2 text-foreground">ปีการศึกษา</h1><p className="text-body-sm text-subtle-foreground">เปลี่ยนปีเพื่อคำนวณชั้นปีใหม่ของทุกรุ่นที่เปิดใช้งาน</p></header>
    <SystemNavigation activePath="/admin/system/academic-year" />
    <AcademicYearManager currentYear={settings.currentAcademicYear} />
  </main>;
}
