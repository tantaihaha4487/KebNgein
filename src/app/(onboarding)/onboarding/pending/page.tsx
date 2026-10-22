import { redirect } from "next/navigation";
import { ACTIVE_HOME_REDIRECT } from "@/lib/auth/home-path";
import { auth } from "@/auth";
import { PendingStatusRefresher } from "@/components/onboarding/pending-status-refresher";
import { OnboardingPanel } from "@/components/onboarding/onboarding-panel";
import { HourglassIcon } from "lucide-react";

export default async function OnboardingPendingPage() {
  const session = await auth();
  if (!session?.user) redirect("/");

  const { status } = session.user;
  if (status === "active") redirect(ACTIVE_HOME_REDIRECT);
  if (status === "onboarding") redirect("/onboarding");
  if (status === "rejected") redirect("/onboarding/rejected");

  return (
    <OnboardingPanel
      accountLabel={session.user.email ?? session.user.name ?? "บัญชี Google"}
      currentStep={3}
    >
      <div className="flex flex-col items-center gap-3 text-center">
        <span
          aria-hidden
          className="flex size-12 items-center justify-center rounded-full bg-warning/[0.15] text-warning-foreground"
        >
          <HourglassIcon className="size-6" />
        </span>
        <div className="flex flex-col gap-1.5">
          <h1 className="font-heading text-h3 text-foreground">รอแอดมินตรวจสอบ</h1>
          <p className="text-body-sm text-subtle-foreground">
            ผู้ดูแลระบบจะตรวจสอบรหัสนักศึกษาและคำขอของคุณ กลับมากดปุ่มนี้เพื่อเช็กผลและเข้าใช้งานต่อได้
            โดยระบบไม่มีอีเมลแจ้งผลอัตโนมัติ
          </p>
        </div>
      </div>
      <PendingStatusRefresher />
    </OnboardingPanel>
  );
}
