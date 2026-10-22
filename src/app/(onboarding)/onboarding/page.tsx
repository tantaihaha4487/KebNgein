import { redirect } from "next/navigation";
import { ACTIVE_HOME_REDIRECT } from "@/lib/auth/home-path";
import { auth } from "@/auth";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { getOnboardingUserFields } from "@/lib/onboarding/get-onboarding-user";
import { OnboardingPanel } from "@/components/onboarding/onboarding-panel";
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
    <OnboardingPanel
      accountLabel={session.user.email ?? session.user.name ?? "บัญชี Google"}
      currentStep={1}
    >
      <div className="flex flex-col gap-1.5">
        <h1 className="font-heading text-h3 text-foreground">ยินยอมนโยบายความเป็นส่วนตัว (PDPA)</h1>
        <p className="text-body-sm text-subtle-foreground">ตรวจสอบข้อมูลที่เก็บและใช้ก่อนให้ความยินยอม</p>
      </div>
      <section
        aria-label="สรุปการใช้ข้อมูลส่วนบุคคล"
        className="rounded-md border border-info/30 bg-info/[0.06] p-4 text-body-sm text-foreground"
      >
        <h2 className="mb-2 font-medium">สรุปก่อนให้ความยินยอม</h2>
        <ul className="list-disc space-y-2 pl-5 marker:text-info-foreground">
          <li>เก็บบัญชี Google อีเมล ชื่อ รหัสนักศึกษา รายการเก็บเงิน สถานะการจ่าย และสลิป</li>
          <li>แอดมินใช้ข้อมูลยืนยันตัวตน ติดตามการจ่าย ตรวจสลิป และทำรายงาน</li>
          <li>ยินยอมเมื่อพร้อม · ยังไม่ระบุระยะเวลาเก็บหรือช่องทางติดต่อแอดมิน และยังไม่มีวิธีขอลบหรือส่งออกข้อมูลในแอป</li>
        </ul>
      </section>
      <details className="rounded-md border border-border px-4 py-1 open:bg-secondary/40">
        <summary className="min-h-11 cursor-pointer py-2.5 text-body-sm font-medium text-foreground outline-none focus-visible:rounded-sm focus-visible:ring-3 focus-visible:ring-ring">
          อ่านข้อความฉบับเต็ม
        </summary>
        <div
          role="region"
          aria-label="ข้อความแจ้งการเก็บและใช้ข้อมูลส่วนบุคคล"
          className="pb-3 text-body-sm text-muted-foreground"
        >
          <p className="whitespace-pre-line">{PDPA_CONSENT_TEXT_TH}</p>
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
    </OnboardingPanel>
  );
}
