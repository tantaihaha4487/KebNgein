import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getOnboardingUserFields } from "@/lib/onboarding/get-onboarding-user";
import { PDPA_CONSENT_TEXT_TH } from "@/lib/constants";

export default async function PdpaConsentPage() {
  const session = await auth();
  if (!session?.user) redirect("/");

  const { status, role } = session.user;
  if (status === "active") redirect(role === "admin" ? "/admin" : "/dashboard");
  if (status === "pending") redirect("/onboarding/pending");
  if (status === "rejected") redirect("/onboarding/rejected");

  const fields = await getOnboardingUserFields(session.user.id);
  if (fields?.pdpaConsentAt) redirect("/onboarding/student-id");

  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 px-4 py-12">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>ยินยอมนโยบายความเป็นส่วนตัว (PDPA)</CardTitle>
          <CardDescription>ก่อนใช้งานระบบ กรุณาอ่านและยินยอมข้อตกลงด้านล่าง</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <p className="whitespace-pre-line text-sm text-muted-foreground">
            {PDPA_CONSENT_TEXT_TH}
          </p>
          <form action="/api/onboarding/pdpa" method="POST" className="flex flex-col gap-4">
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                name="consent"
                required
                className="mt-1 size-4 shrink-0 rounded border-border"
              />
              <span>ฉันรับทราบและยินยอมให้ระบบจัดเก็บและใช้ข้อมูลตามที่ระบุข้างต้น</span>
            </label>
            <Button type="submit" className="w-full" size="lg">
              ยินยอมและดำเนินการต่อ
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
