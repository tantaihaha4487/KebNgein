import { redirect } from "next/navigation";
import { ACTIVE_HOME_REDIRECT } from "@/lib/auth/home-path";
import { auth } from "@/auth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getOnboardingUserFields } from "@/lib/onboarding/get-onboarding-user";
import { OnboardingSteps } from "@/components/onboarding/onboarding-steps";
import { OnboardingAccount } from "@/components/onboarding/onboarding-account";
import { FadeIn } from "@/components/motion/fade-in";
import { PDPA_CONSENT_TEXT_TH } from "@/lib/constants";

export default async function PdpaConsentPage() {
  const session = await auth();
  if (!session?.user) redirect("/");

  const { status } = session.user;
  if (status === "active") redirect(ACTIVE_HOME_REDIRECT);
  if (status === "pending") redirect("/onboarding/pending");
  if (status === "rejected") redirect("/onboarding/rejected");

  const fields = await getOnboardingUserFields(session.user.id);
  if (fields?.pdpaConsentAt) redirect("/onboarding/student-id");

  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 px-4 py-12">
      <OnboardingAccount accountLabel={session.user.email ?? session.user.name ?? "บัญชี Google"} />
      <OnboardingSteps current={1} />
      <FadeIn className="w-full max-w-md">
      <Card variant="elevated" className="w-full">
        <CardHeader>
          <CardTitle as="h1">ยินยอมนโยบายความเป็นส่วนตัว (PDPA)</CardTitle>
          <CardDescription>ตรวจสอบข้อมูลที่ระบบเก็บและใช้ รวมถึงหัวข้อที่ยังไม่ได้ระบุ ก่อนให้ความยินยอม</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div
            role="region"
            aria-label="ข้อความแจ้งการเก็บและใช้ข้อมูลส่วนบุคคล"
            tabIndex={0}
            className="max-h-56 overflow-y-auto rounded-md border border-border bg-secondary/50 p-4"
          >
            <p className="whitespace-pre-line text-body-sm text-muted-foreground">
              {PDPA_CONSENT_TEXT_TH}
            </p>
          </div>
          <details className="rounded-md border border-border px-4 py-2 open:bg-secondary/40">
            <summary className="min-h-11 cursor-pointer py-2 text-body-sm font-medium text-foreground outline-none focus-visible:rounded-sm focus-visible:ring-3 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background">
              อ่านรายละเอียดข้อมูลและหัวข้อที่ยังไม่ได้ระบุ
            </summary>
            <div className="flex flex-col gap-3 pb-3 text-body-sm text-muted-foreground">
              <p>
                ระบบใช้ข้อมูลบัญชี Google อีเมล ชื่อ รหัสนักศึกษา รายการเก็บเงิน สถานะชำระเงิน และสลิป
                เพื่อยืนยันตัวตน ติดตามการชำระ ตรวจสอบหลักฐาน และจัดทำรายงาน โดยผู้ดูแลระบบ
              </p>
              <div className="rounded-md border border-warning/40 bg-warning/[0.08] p-3 text-warning-foreground">
                <p className="font-medium">ข้อมูลที่ยังไม่ได้ระบุ</p>
                <p>
                  ระบบนี้ยังไม่ได้ระบุระยะเวลาเก็บข้อมูลหรือช่องทางติดต่อผู้รับผิดชอบ และยังไม่มีเครื่องมือขอลบหรือส่งออกข้อมูลในแอป
                  หากต้องการข้อมูลเหล่านี้ โปรดสอบถามผู้ดูแลระบบก่อนให้ความยินยอม
                </p>
              </div>
            </div>
          </details>
          <form action="/api/onboarding/pdpa" method="POST" className="flex flex-col gap-4">
            {/* Native input, not the Base UI Checkbox: this form is a plain server-side
                POST with no client JS, and `accent-color` gives the navy fill without it. */}
            <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-md p-1 text-body-sm">
              <input
                type="checkbox"
                name="consent"
                required
                className="mt-0.5 size-[18px] shrink-0 cursor-pointer rounded-sm accent-primary outline-none"
              />
              <span>ฉันรับทราบและยินยอมให้ระบบจัดเก็บและใช้ข้อมูลตามที่ระบุข้างต้น</span>
            </label>
            <Button type="submit" className="w-full" size="lg">
              ยินยอมและดำเนินการต่อ
            </Button>
          </form>
        </CardContent>
      </Card>
      </FadeIn>
    </main>
  );
}
