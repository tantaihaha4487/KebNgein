import { requireSuperAdminPage } from "@/lib/auth/page-session";
import { AcademicYearManager } from "@/components/system/academic-year-manager";
import { SystemSettingsForm } from "@/components/system/system-settings-form";
import { AdminPage } from "@/components/admin-ui/admin-page";
import { AdminPageHeader } from "@/components/admin-ui/page-header";
import { getSettings } from "@/lib/settings/get-settings";

export default async function SystemSettingsPage() {
  await requireSuperAdminPage();
  const settings = await getSettings();
  return <AdminPage width="form">
    <AdminPageHeader scope={{ kind: "system" }} title="ตั้งค่าระบบ" description="มีผลกับทุกรุ่น" />
    <section id="academic-year" aria-labelledby="academic-year-heading" className="flex scroll-mt-24 flex-col gap-4">
      <h2 id="academic-year-heading" className="font-heading text-h3 text-foreground">ปีการศึกษา</h2>
      <AcademicYearManager currentYear={settings.currentAcademicYear} />
    </section>
    <SystemSettingsForm initial={{ emailSendingEnabled: settings.emailSendingEnabled, ocrEnabled: settings.ocrEnabled, automaticCyclesEnabled: settings.automaticCyclesEnabled, appDisplayName: settings.appDisplayName ?? "KebNgein", supportContact: settings.supportContact ?? "" }} />
  </AdminPage>;
}
