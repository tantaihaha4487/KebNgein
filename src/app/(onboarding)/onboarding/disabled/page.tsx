import { redirect } from "next/navigation";
import { ACTIVE_HOME_REDIRECT } from "@/lib/auth/home-path";
import { auth, signOut } from "@/auth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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

  async function signOutAction() {
    "use server";
    await signOut({ redirectTo: "/" });
  }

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
            หากคิดว่าปิดใช้งานผิดพลาด โปรดติดต่อผู้ดูแลรุ่นผ่านช่องทางที่คุณใช้อยู่
            หรือลงชื่อออกเพื่อเปลี่ยนบัญชี Google
          </CardDescription>
        </CardHeader>
        <CardContent className="flex justify-center">
          <form action={signOutAction}>
            <Button type="submit" variant="outline" className="min-h-11">
              ออกจากระบบ / เปลี่ยนบัญชี
            </Button>
          </form>
        </CardContent>
      </Card>
      </FadeIn>
    </main>
  );
}
