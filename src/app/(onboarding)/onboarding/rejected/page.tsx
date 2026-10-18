import { redirect } from "next/navigation";
import { ACTIVE_HOME_REDIRECT } from "@/lib/auth/home-path";
import { auth } from "@/auth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FadeIn } from "@/components/motion/fade-in";
import { AlertCircleIcon } from "lucide-react";
import { getOnboardingUserFields } from "@/lib/onboarding/get-onboarding-user";
import { SAFE_ERROR_MESSAGES_TH, STUDENT_ID_LENGTH } from "@/lib/constants";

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
    <main className="flex flex-1 flex-col items-center justify-center gap-6 px-4 py-12">
      <FadeIn className="w-full max-w-sm">
      <Card variant="elevated" className="w-full">
        <CardHeader className="items-center text-center">
          <span
            aria-hidden
            className="mx-auto mb-1 flex size-12 items-center justify-center rounded-full bg-destructive/[0.10] text-destructive-hover"
          >
            <AlertCircleIcon className="size-6" />
          </span>

          <CardTitle as="h1">คำขอไม่ผ่านการตรวจสอบ</CardTitle>
          <CardDescription>
            {fields?.rejectionReason
              ? `เหตุผล: ${fields.rejectionReason}`
              : "แอดมินไม่อนุมัติคำขอเชื่อมบัญชีของคุณ"}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form action="/api/onboarding/student-id" method="POST" className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="studentId">กรอกรหัสนักศึกษาใหม่อีกครั้ง</Label>
              <Input
                id="studentId"
                name="studentId"
                inputMode="numeric"
                autoComplete="off"
                maxLength={STUDENT_ID_LENGTH}
                placeholder="เช่น 65123456789"
                defaultValue={fields?.submittedStudentId ?? ""}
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
              ส่งคำขออีกครั้ง
            </Button>
          </form>
        </CardContent>
      </Card>
      </FadeIn>
    </main>
  );
}
