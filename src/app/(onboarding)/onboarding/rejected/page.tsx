import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ACTIVE_HOME_REDIRECT } from "@/lib/auth/home-path";
import { auth } from "@/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { OnboardingPanel } from "@/components/onboarding/onboarding-panel";
import { AlertCircleIcon } from "lucide-react";
import { getOnboardingUserFields } from "@/lib/onboarding/get-onboarding-user";
import { SAFE_ERROR_MESSAGES_TH, STUDENT_ID_LENGTH } from "@/lib/constants";

export const metadata: Metadata = {
  title: "คำขอไม่ผ่าน",
};

export default async function OnboardingRejectedPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/");

  const { status } = session.user;
  if (status === "active") redirect(ACTIVE_HOME_REDIRECT);
  if (status === "onboarding") redirect("/onboarding");
  if (status === "pending") redirect("/onboarding/pending");

  const fields = await getOnboardingUserFields(session.user.id);
  const { error } = await searchParams;

  return (
    <OnboardingPanel accountLabel={session.user.email ?? session.user.name ?? "บัญชี Google"} currentStep={2}>
      <div className="flex flex-col items-center gap-3 text-center">
        <span
          aria-hidden
          className="flex size-12 items-center justify-center rounded-full bg-destructive/[0.10] text-destructive-hover"
        >
          <AlertCircleIcon className="size-6" />
        </span>
        <div className="flex flex-col gap-1.5">
          <h1 className="font-heading text-h3 text-foreground">คำขอไม่ผ่าน</h1>
          <p className="text-body-sm text-subtle-foreground">
            {fields?.rejectionReason
              ? `เหตุผล: ${fields.rejectionReason}`
              : "แอดมินไม่อนุมัติคำขอ"}
          </p>
        </div>
        <form action="/api/onboarding/student-id" method="POST" className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="studentId">รหัสนักศึกษา</Label>
            <p id="student-id-guidance" className="rounded-md border border-warning/40 bg-warning/[0.08] p-3 text-caption text-warning-foreground">
              11 หลัก เช่น 65123456789 · เลข 2 หลักแรกต้องตรงกับรุ่น
            </p>
            <Input
              id="studentId"
              name="studentId"
              inputMode="numeric"
              autoComplete="off"
              maxLength={STUDENT_ID_LENGTH}
              defaultValue={error === "invalid" ? "" : fields?.submittedStudentId ?? ""}
              aria-describedby={error === "invalid" ? "student-id-guidance invalid-student-id-error" : "student-id-guidance"}
              aria-invalid={error === "invalid"}
              className="border-warning/60 focus-visible:ring-warning/30"
              required
            />
            {error === "invalid" && (
              <p id="invalid-student-id-error" role="alert" className="text-caption text-destructive">
                {SAFE_ERROR_MESSAGES_TH.invalidStudentId}
              </p>
            )}
          </div>
          <Button type="submit" className="w-full" size="lg">
            ส่งอีกครั้ง
          </Button>
        </form>
      </div>
    </OnboardingPanel>
  );
}
