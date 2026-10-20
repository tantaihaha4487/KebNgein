import Link from "next/link";
import { ArrowRightIcon } from "lucide-react";
import { requireSuperAdminPage } from "@/lib/auth/page-session";
import { SystemSettingsForm } from "@/components/system/system-settings-form";
import { AdminPage } from "@/components/admin-ui/admin-page";
import { AdminPageHeader } from "@/components/admin-ui/page-header";
import { DataPanel } from "@/components/admin-ui/data-panel";
import { SettingRow } from "@/components/admin-ui/setting-row";
import { Button } from "@/components/ui/button";
import { getSettings } from "@/lib/settings/get-settings";

export default async function SystemSettingsPage() {
  await requireSuperAdminPage();
  const settings = await getSettings();
  return <AdminPage width="form">
    <AdminPageHeader scope={{ kind: "system" }} title="ตั้งค่าระบบ" description="มีผลกับทุกรุ่น และบันทึกประวัติการเปลี่ยนแปลง" />
    <DataPanel title="ปีการศึกษา" description="ปีปัจจุบันมีผลต่อการแสดงชั้นปีของทุกรุ่น">
      <SettingRow label="ปีการศึกษาปัจจุบัน" control={<span className="font-heading text-h3 text-foreground">พ.ศ. {settings.currentAcademicYear}</span>} />
      <div className="border-t border-border px-4 py-3 sm:px-6">
        <Button nativeButton={false} variant="outline" render={<Link href="/admin/system/academic-year" />}><ArrowRightIcon aria-hidden />จัดการปีการศึกษา</Button>
      </div>
    </DataPanel>
    <SystemSettingsForm initial={{ emailSendingEnabled: settings.emailSendingEnabled, ocrEnabled: settings.ocrEnabled, automaticCyclesEnabled: settings.automaticCyclesEnabled, appDisplayName: settings.appDisplayName ?? "KebNgein" }} />
  </AdminPage>;
}
