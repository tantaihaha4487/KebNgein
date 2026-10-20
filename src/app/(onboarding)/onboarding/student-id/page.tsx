import { redirect } from "next/navigation";
import { ACTIVE_HOME_REDIRECT } from "@/lib/auth/home-path";
import { auth } from "@/auth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { OnboardingSteps } from "@/components/onboarding/onboarding-steps";
import { OnboardingAccount } from "@/components/onboarding/onboarding-account";
import { FadeIn } from "@/components/motion/fade-in";
import { getOnboardingUserFields } from "@/lib/onboarding/get-onboarding-user";
import { SAFE_ERROR_MESSAGES_TH, STUDENT_ID_LENGTH } from "@/lib/constants";

export default async function StudentIdPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/");

  const { status } = session.user;
  if (status === "active") redirect(ACTIVE_HOME_REDIRECT);
  if (status === "pending") redirect("/onboarding/pending");
  if (status === "rejected") redirect("/onboarding/rejected");

  const fields = await getOnboardingUserFields(session.user.id);
  if (!fields?.pdpaConsentAt) redirect("/onboarding");

  const { error } = await searchParams;

  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 px-4 py-12">
      <OnboardingAccount accountLabel={session.user.email ?? session.user.name ?? "บัญชี Google"} />
      <OnboardingSteps current={2} />
      <FadeIn className="w-full max-w-sm">
      <Card variant="elevated" className="w-full">
        <CardHeader>
          <CardTitle as="h1">กรอกรหัสนักศึกษา</CardTitle>
          <CardDescription>กรอกรหัสนักศึกษา {STUDENT_ID_LENGTH} หลัก เพื่อเชื่อมบัญชีของคุณ</CardDescription>
        </CardHeader>
        <CardContent>
          <form action="/api/onboarding/student-id" method="POST" className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="studentId">รหัสนักศึกษา</Label>
              <Input
                id="studentId"
                name="studentId"
                inputMode="numeric"
                autoComplete="off"
                maxLength={STUDENT_ID_LENGTH}
                placeholder="เช่น 65123456789"
                defaultValue={fields.submittedStudentId ?? ""}
                aria-invalid={error === "invalid"}
                required
              />
              {error === "invalid" && (
                <p role="alert" className="text-caption text-destructive">
                  {SAFE_ERROR_MESSAGES_TH.invalidStudentId}
                </p>
              )}
            </div>
            <Button type="submit" className="w-full" size="lg">
              ยืนยันรหัสนักศึกษา
            </Button>
          </form>
        </CardContent>
      </Card>
      </FadeIn>
    </main>
  );
}
