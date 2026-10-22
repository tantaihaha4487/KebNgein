import { redirect } from "next/navigation";
import { ACTIVE_HOME_REDIRECT } from "@/lib/auth/home-path";
import { auth, signIn } from "@/auth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FadeIn } from "@/components/motion/fade-in";

export default async function LandingPage() {
  const session = await auth();
  if (session?.user) {
    const { status } = session.user;
    if (status === "active") {
      redirect(ACTIVE_HOME_REDIRECT);
    }
    if (status === "rejected") redirect("/onboarding/rejected");
    if (status === "pending") redirect("/onboarding/pending");
    redirect("/onboarding");
  }

  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-8 px-4 py-12">
      <FadeIn>
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="flex size-16 items-center justify-center rounded-xl bg-primary-soft font-heading text-3xl font-bold text-primary-soft-foreground">
            ฿
          </div>
          <h1 className="font-heading text-h1 text-foreground">KebNgein เก็บเงิน</h1>
          <p className="max-w-sm text-body text-subtle-foreground">
            ระบบเก็บเงินกลุ่มนักศึกษา จัดการเรียกเงิน ติดตามการจ่าย
            และหลักฐานสลิปในที่เดียว
          </p>
        </div>
      </FadeIn>

      <FadeIn delay={0.08}>
        <Card variant="elevated" className="w-full max-w-sm">
          <CardHeader className="text-center">
            <CardTitle>เข้าสู่ระบบ</CardTitle>
            <CardDescription>
              สำหรับนักศึกษาและบุคลากรมหาวิทยาลัยอุบลราชธานีเท่านั้น
              (อีเมล @ubu.ac.th)
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              action={async () => {
                "use server";
                await signIn("google", { redirectTo: "/onboarding" });
              }}
            >
              <Button type="submit" className="w-full" size="lg">
                เข้าสู่ระบบด้วย Google
              </Button>
            </form>
          </CardContent>
        </Card>
      </FadeIn>

      <FadeIn delay={0.16}>
        <p className="max-w-sm text-center text-caption text-subtle-foreground">
          การเข้าสู่ระบบถือว่าคุณรับทราบว่าระบบจะขอให้ยืนยันตัวตนและยินยอมนโยบายความเป็นส่วนตัว
          (PDPA) ในขั้นตอนถัดไป
        </p>
      </FadeIn>
    </main>
  );
}
