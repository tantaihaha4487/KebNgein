import { redirect } from "next/navigation";
import { ACTIVE_HOME_REDIRECT } from "@/lib/auth/home-path";
import { auth } from "@/auth";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FadeIn } from "@/components/motion/fade-in";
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
    <main className="flex flex-1 flex-col items-center justify-center gap-6 px-4 py-12">
      <FadeIn className="w-full max-w-sm">
      <Card variant="elevated" className="w-full">
        <CardHeader className="items-center text-center">
          <span
            aria-hidden
            className="mx-auto mb-1 flex size-12 items-center justify-center rounded-full bg-secondary text-subtle-foreground"
          >
            <BanIcon className="size-6" />
          </span>

          <CardTitle as="h1">บัญชีถูกปิดใช้งาน</CardTitle>
          <CardDescription>
            บัญชีของคุณถูกปิดใช้งานโดยแอดมิน จึงไม่สามารถเข้าใช้งานระบบได้ในขณะนี้
            กรุณาติดต่อแอดมินหากคิดว่านี่เป็นข้อผิดพลาด
          </CardDescription>
        </CardHeader>
      </Card>
      </FadeIn>
    </main>
  );
}
