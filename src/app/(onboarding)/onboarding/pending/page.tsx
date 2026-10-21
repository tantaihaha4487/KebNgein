import { redirect } from "next/navigation";
import { ACTIVE_HOME_REDIRECT } from "@/lib/auth/home-path";
import { auth, signOut } from "@/auth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PendingStatusRefresher } from "@/components/onboarding/pending-status-refresher";
import { OnboardingSteps } from "@/components/onboarding/onboarding-steps";
import { FadeIn } from "@/components/motion/fade-in";
import { HourglassIcon } from "lucide-react";

export default async function OnboardingPendingPage() {
  const session = await auth();
  if (!session?.user) redirect("/");

  const { status } = session.user;
  if (status === "active") redirect(ACTIVE_HOME_REDIRECT);
  if (status === "onboarding") redirect("/onboarding");
  if (status === "rejected") redirect("/onboarding/rejected");

  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 px-4 py-12">
      <OnboardingSteps current={3} />
      <FadeIn className="w-full max-w-sm">
      <Card variant="elevated" className="w-full">
        <CardHeader className="items-center text-center">
          <span
            aria-hidden
            className="mx-auto mb-1 flex size-12 items-center justify-center rounded-full bg-warning/[0.15] text-warning-foreground"
          >
            <HourglassIcon className="size-6" />
          </span>

          <CardTitle as="h1">รอแอดมินตรวจสอบ</CardTitle>
          <CardDescription>
            ผู้ดูแลระบบจะตรวจสอบรหัสนักศึกษาและคำขอของคุณ กลับมากดปุ่มนี้เพื่อเช็กผลและเข้าใช้งานต่อได้
            โดยระบบไม่มีอีเมลแจ้งผลอัตโนมัติ
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <PendingStatusRefresher />
          <form
            action={async () => {
              "use server";
              await signOut({ redirectTo: "/" });
            }}
          >
            <Button type="submit" variant="ghost" className="w-full">
              ออกจากระบบ
            </Button>
          </form>
        </CardContent>
      </Card>
      </FadeIn>
    </main>
  );
}
