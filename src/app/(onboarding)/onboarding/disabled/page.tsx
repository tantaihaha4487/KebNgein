import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default async function OnboardingDisabledPage() {
  const session = await auth();
  if (!session?.user) redirect("/");

  const { status, role } = session.user;
  if (status === "active") redirect(role === "admin" ? "/admin" : "/dashboard");
  if (status === "onboarding") redirect("/onboarding");
  if (status === "pending") redirect("/onboarding/pending");
  if (status === "rejected") redirect("/onboarding/rejected");

  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 px-4 py-12">
      <Card className="w-full max-w-sm">
        <CardHeader className="text-center">
          <CardTitle>บัญชีถูกปิดใช้งาน</CardTitle>
          <CardDescription>
            บัญชีของคุณถูกปิดใช้งานโดยแอดมิน จึงไม่สามารถเข้าใช้งานระบบได้ในขณะนี้
            กรุณาติดต่อแอดมินหากคิดว่านี่เป็นข้อผิดพลาด
          </CardDescription>
        </CardHeader>
      </Card>
    </main>
  );
}
