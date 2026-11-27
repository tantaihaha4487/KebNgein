import type { Metadata } from "next";
import { requireSuperAdminPage } from "@/lib/auth/page-session";
import { AdminPage } from "@/components/admin-ui/admin-page";
import { AdminPageHeader } from "@/components/admin-ui/page-header";
import { SlipApiManager } from "@/components/system/slip-api-manager";
import { getPublicSlipApiSettings } from "@/lib/slip-verification/config";

export const metadata: Metadata = {
  title: "API ตรวจสลิป",
};

export default async function SystemSlipApiPage() {
  await requireSuperAdminPage();
  const settings = await getPublicSlipApiSettings();

  return (
    <AdminPage width="form">
      <AdminPageHeader
        scope={{ kind: "system" }}
        crumbs={[{ href: "/admin/system/settings", label: "ตั้งค่าระบบ" }]}
        title="API ตรวจสลิป"
        description="ตรวจสอบ BOT Mini-QR ภายในระบบก่อนเสมอ แล้วจึงส่งต่อให้ผู้ให้บริการ API ภายนอกเมื่อเปิดใช้งาน"
      />
      <SlipApiManager initial={settings} />
    </AdminPage>
  );
}
