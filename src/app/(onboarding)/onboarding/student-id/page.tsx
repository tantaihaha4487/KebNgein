import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ACTIVE_HOME_REDIRECT } from "@/lib/auth/home-path";
import { auth } from "@/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { OnboardingPanel } from "@/components/onboarding/onboarding-panel";
import { getOnboardingUserFields } from "@/lib/onboarding/get-onboarding-user";
import { SAFE_ERROR_MESSAGES_TH, STUDENT_ID_LENGTH } from "@/lib/constants";

export const metadata: Metadata = {
  title: "กรอกรหัสนักศึกษา",
};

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
    <OnboardingPanel
      accountLabel={session.user.email ?? session.user.name ?? "บัญชี Google"}
      currentStep={2}
    >
      <div className="flex flex-col gap-1.5">
        <h1 className="font-heading text-h3 text-foreground">กรอกรหัสนักศึกษา</h1>
      </div>
      <form action="/api/onboarding/student-id" method="POST" className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <Label htmlFor="studentId">รหัสนักศึกษา</Label>
          <p id="student-id-hint" className="text-caption text-subtle-foreground">
            {STUDENT_ID_LENGTH} หลัก เช่น 65123456789
          </p>
          <Input
            id="studentId"
            name="studentId"
            inputMode="numeric"
            autoComplete="off"
            maxLength={STUDENT_ID_LENGTH}
            defaultValue={error === "invalid" ? "" : fields.submittedStudentId ?? ""}
            aria-describedby={error === "invalid" ? "student-id-hint invalid-student-id-error" : "student-id-hint"}
            aria-invalid={error === "invalid"}
            required
          />
          {error === "invalid" && (
            <p id="invalid-student-id-error" role="alert" className="text-caption text-destructive">
              {SAFE_ERROR_MESSAGES_TH.invalidStudentId}
            </p>
          )}
        </div>
        <Button type="submit" className="w-full" size="lg">
          ถัดไป
        </Button>
      </form>
    </OnboardingPanel>
  );
}
