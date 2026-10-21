import { redirect } from "next/navigation";
import { ACTIVE_HOME_REDIRECT } from "@/lib/auth/home-path";
import { auth } from "@/auth";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
          <section
            aria-label="สรุปการใช้ข้อมูลส่วนบุคคล"
            className="rounded-md border border-info/30 bg-info/[0.06] p-4 text-body-sm text-foreground"
          >
            <h2 className="mb-2 font-medium">สรุปก่อนให้ความยินยอม</h2>
            <ul className="list-disc space-y-2 pl-5 marker:text-info-foreground">
              <li>เก็บบัญชี Google อีเมล ชื่อ รหัสนักศึกษา รายการเก็บเงิน สถานะชำระ และสลิป</li>
              <li>ผู้ดูแลระบบใช้ข้อมูลเพื่อยืนยันตัวตน ติดตามการชำระ ตรวจสลิป และจัดทำรายงาน</li>
              <li>คุณยังไม่ต้องยินยอมจนกว่าจะพร้อม ส่วนระยะเวลาเก็บ ช่องทางติดต่อ และวิธีขอลบหรือส่งออกข้อมูลยังไม่ระบุ โปรดสอบถามผู้ดูแลก่อน</li>
            </ul>
          </section>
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
            <label htmlFor="pdpa-consent" className="flex min-h-11 cursor-pointer items-start gap-3 rounded-md p-1 text-body-sm">
              <Checkbox id="pdpa-consent" name="consent" required className="mt-0.5" />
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
