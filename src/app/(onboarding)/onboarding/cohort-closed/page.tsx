import { redirect } from "next/navigation";
import { ACTIVE_HOME_REDIRECT } from "@/lib/auth/home-path";
import { auth, signOut } from "@/auth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FadeIn } from "@/components/motion/fade-in";
import { BanIcon } from "lucide-react";
import { getCohortClosedPageDecision } from "@/components/onboarding/cohort-closed-guard";

export default async function CohortClosedPage() {
  const session = await auth();
  const decision = getCohortClosedPageDecision(session?.user?.status ?? null);

  if (decision === "sign-in") redirect("/");
  if (decision === "active-home") redirect(ACTIVE_HOME_REDIRECT);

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
            <CardTitle as="h1">เข้าใช้งานไม่ได้</CardTitle>
            <CardDescription>
              รุ่นนี้ปิดการใช้งานแล้ว หากคิดว่าข้อมูลคลาดเคลื่อน โปรดติดต่อผู้ดูแลรุ่นผ่านช่องทางที่คุณใช้อยู่
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              action={async () => {
                "use server";
                await signOut({ redirectTo: "/" });
              }}
            >
              <Button type="submit" variant="ghost" size="lg" className="w-full">
                ออกจากระบบ
              </Button>
            </form>
          </CardContent>
        </Card>
      </FadeIn>
    </main>
  );
}
