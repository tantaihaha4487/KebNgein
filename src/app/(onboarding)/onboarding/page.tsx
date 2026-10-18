import { redirect } from "next/navigation";
import { ACTIVE_HOME_REDIRECT } from "@/lib/auth/home-path";
import { auth } from "@/auth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getOnboardingUserFields } from "@/lib/onboarding/get-onboarding-user";
import { OnboardingSteps } from "@/components/onboarding/onboarding-steps";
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
      <OnboardingSteps current={1} />
      <FadeIn className="w-full max-w-md">
      <Card variant="elevated" className="w-full">
        <CardHeader>
          <CardTitle as="h1">ยินยอมนโยบายความเป็นส่วนตัว (PDPA)</CardTitle>
          <CardDescription>ก่อนใช้งานระบบ กรุณาอ่านและยินยอมข้อตกลงด้านล่าง</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="max-h-56 overflow-y-auto rounded-md border border-border bg-secondary/50 p-4">
            <p className="whitespace-pre-line text-body-sm text-muted-foreground">
              {PDPA_CONSENT_TEXT_TH}
            </p>
          </div>
          <form action="/api/onboarding/pdpa" method="POST" className="flex flex-col gap-4">
            {/* Native input, not the Base UI Checkbox: this form is a plain server-side
                POST with no client JS, and `accent-color` gives the navy fill without it. */}
            <label className="flex cursor-pointer items-start gap-3 rounded-md p-1 text-body-sm has-focus-visible:ring-3 has-focus-visible:ring-ring/25">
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
