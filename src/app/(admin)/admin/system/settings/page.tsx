import Link from "next/link";
import { ArrowRightIcon } from "lucide-react";
import { requireSuperAdminPage } from "@/lib/auth/page-session";
import { SystemSettingsForm } from "@/components/system/system-settings-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getSettings } from "@/lib/settings/get-settings";
import { SystemNavigation } from "@/components/system/system-navigation";

export default async function SystemSettingsPage() {
  await requireSuperAdminPage();
  const settings = await getSettings();
  return <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8">
    <header className="flex flex-col gap-1"><h1 className="font-heading text-h2 text-foreground">ตั้งค่าระบบ</h1><p className="text-body-sm text-subtle-foreground">ควบคุมบริการที่ใช้ร่วมกันในทุก cohort</p></header>
    <SystemNavigation activePath="/admin/system/settings" />
    <Card><CardHeader><CardTitle>ปีการศึกษา</CardTitle><CardDescription>ปีปัจจุบันมีผลต่อการแสดงชั้นปีของทุกรุ่น</CardDescription></CardHeader><CardContent className="flex items-center justify-between gap-4"><p className="font-heading text-h3">พ.ศ. {settings.currentAcademicYear}</p><Button nativeButton={false} variant="outline" render={<Link href="/admin/system/academic-year" />}><ArrowRightIcon aria-hidden />จัดการปีการศึกษา</Button></CardContent></Card>
    <SystemSettingsForm initial={{ emailSendingEnabled: settings.emailSendingEnabled, ocrEnabled: settings.ocrEnabled, automaticCyclesEnabled: settings.automaticCyclesEnabled, appDisplayName: settings.appDisplayName ?? "KebNgein" }} />
  </main>;
}
