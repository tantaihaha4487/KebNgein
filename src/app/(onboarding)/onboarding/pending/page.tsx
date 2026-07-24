import { redirect } from "next/navigation";
import { auth, signOut } from "@/auth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PendingStatusRefresher } from "@/components/onboarding/pending-status-refresher";

export default async function OnboardingPendingPage() {
  const session = await auth();
  if (!session?.user) redirect("/");

  const { status, role } = session.user;
  if (status === "active") redirect(role === "admin" ? "/admin" : "/dashboard");
  if (status === "onboarding") redirect("/onboarding");
  if (status === "rejected") redirect("/onboarding/rejected");

  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 px-4 py-12">
      <Card className="w-full max-w-sm">
        <CardHeader className="text-center">
          <CardTitle>รอแอดมินตรวจสอบ</CardTitle>
          <CardDescription>
            บัญชีของคุณอยู่ระหว่างรอแอดมินตรวจสอบและอนุมัติ กรุณารอการติดต่อกลับ
            หรือกดตรวจสอบสถานะอีกครั้งภายหลัง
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
    </main>
  );
}
