import { redirect } from "next/navigation";
import { ACTIVE_HOME_REDIRECT } from "@/lib/auth/home-path";
import { auth } from "@/auth";
import { OnboardingPanel } from "@/components/onboarding/onboarding-panel";
import { BanIcon } from "lucide-react";

export default async function OnboardingDisabledPage() {
  const session = await auth();
  if (!session?.user) redirect("/");

  const { status } = session.user;
  if (status === "active") redirect(ACTIVE_HOME_REDIRECT);
  if (status === "onboarding") redirect("/onboarding");
  if (status === "pending") redirect("/onboarding/pending");
  if (status === "rejected") redirect("/onboarding/rejected");

  return (
    <OnboardingPanel accountLabel={session.user.email ?? session.user.name ?? "บัญชี Google"}>
      <div className="flex flex-col items-center gap-3 text-center">
        <span
          aria-hidden
          className="flex size-12 items-center justify-center rounded-full bg-secondary text-subtle-foreground"
        >
          <BanIcon className="size-6" />
        </span>
        <div className="flex flex-col gap-1.5">
          <h1 className="font-heading text-h3 text-foreground">บัญชีถูกปิดใช้งาน</h1>
          <p className="text-body-sm text-subtle-foreground">
            บัญชีของคุณถูกปิดใช้งานโดยแอดมิน จึงไม่สามารถเข้าใช้งานระบบได้ในขณะนี้
            หากคิดว่าปิดใช้งานผิดพลาด โปรดติดต่อผู้ดูแลรุ่นผ่านช่องทางที่คุณใช้อยู่
            หรือลงชื่อออกเพื่อเปลี่ยนบัญชี Google
          </p>
        </div>
      </div>
    </OnboardingPanel>
  );
}
