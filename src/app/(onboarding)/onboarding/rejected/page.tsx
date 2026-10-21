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
              <p id="student-id-guidance" className="rounded-md border border-warning/40 bg-warning/[0.08] p-3 text-caption text-warning-foreground">
                ตรวจว่าพิมพ์รหัสครบ 11 หลักและเลข 2 หลักแรกตรงกับรุ่น สาเหตุที่พบบ่อยคือพิมพ์ผิดหรือรหัสไม่ตรงรุ่น
                หากรหัสถูกต้องแล้ว โปรดติดต่อผู้ดูแลรุ่นผ่านช่องทางที่คุณใช้อยู่
              </p>
              <Input
                id="studentId"
                name="studentId"
                inputMode="numeric"
                autoComplete="off"
                maxLength={STUDENT_ID_LENGTH}
                placeholder="เช่น 65123456789"
                defaultValue={fields?.submittedStudentId ?? ""}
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
              ส่งคำขออีกครั้ง
            </Button>
          </form>
        </CardContent>
      </Card>
      </FadeIn>
    </main>
  );
}
