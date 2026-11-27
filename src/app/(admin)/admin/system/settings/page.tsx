import type { Metadata } from "next";
import Link from "next/link";
import { requireSuperAdminPage } from "@/lib/auth/page-session";
import { AcademicYearManager } from "@/components/system/academic-year-manager";
import { SystemSettingsForm } from "@/components/system/system-settings-form";
import { AdminPage } from "@/components/admin-ui/admin-page";
import { AdminPageHeader } from "@/components/admin-ui/page-header";
import { DataPanel } from "@/components/admin-ui/data-panel";
import { SettingRow } from "@/components/admin-ui/setting-row";
import { Button } from "@/components/ui/button";
import { getSettings } from "@/lib/settings/get-settings";

export const metadata: Metadata = {
  title: "ตั้งค่าระบบ",
};

export default async function SystemSettingsPage() {
  await requireSuperAdminPage();
  const settings = await getSettings();
  const slipApiStatus = settings.slipVerification?.enabled && settings.slipVerification.provider !== "none"
    ? `เปิดใช้งาน (${settings.slipVerification.provider})`
    : "ใช้ BOT Mini-QR ภายในเท่านั้น";
  return <AdminPage width="form">
    <AdminPageHeader scope={{ kind: "system" }} title="ตั้งค่าระบบ" description="มีผลกับทุกรุ่น" />
    <section id="academic-year" aria-labelledby="academic-year-heading" className="flex scroll-mt-24 flex-col gap-4">
      <h2 id="academic-year-heading" className="font-heading text-h3 text-foreground">ปีการศึกษา</h2>
      <AcademicYearManager currentYear={settings.currentAcademicYear} />
    </section>
    <DataPanel title="API ตรวจสลิป" description="ตั้งค่าผู้ให้บริการภายนอกเพิ่มเติมจาก BOT Mini-QR ภายในระบบ">
      <SettingRow
        label="สถานะปัจจุบัน"
        description={slipApiStatus}
        control={
          <Button variant="outline" nativeButton={false} render={<Link href="/admin/system/slip-api" />}>
            จัดการ API ตรวจสลิป
          </Button>
        }
      />
    </DataPanel>
    <SystemSettingsForm initial={{ emailSendingEnabled: settings.emailSendingEnabled, ocrEnabled: settings.ocrEnabled, automaticCyclesEnabled: settings.automaticCyclesEnabled, appDisplayName: settings.appDisplayName ?? "KebNgein", supportContact: settings.supportContact ?? "" }} />
  </AdminPage>;
}
