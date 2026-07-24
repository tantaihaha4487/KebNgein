import { redirect } from "next/navigation";
import { auth, signIn } from "@/auth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default async function LandingPage() {
  const session = await auth();
  if (session?.user) {
    const { status, role } = session.user;
    if (status === "active") {
      redirect(role === "admin" ? "/admin" : "/dashboard");
    }
    if (status === "rejected") redirect("/onboarding/rejected");
    if (status === "pending") redirect("/onboarding/pending");
    redirect("/onboarding");
  }

  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-8 px-4 py-12">
      <div className="flex flex-col items-center gap-2 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-primary text-3xl font-bold text-primary-foreground">
          ฿
        </div>
        <h1 className="text-3xl font-bold tracking-tight">KebNgein เก็บเงิน</h1>
        <p className="max-w-sm text-balance text-muted-foreground">
          ระบบเก็บเงินกลุ่มนักศึกษา จัดการเรียกเงิน ติดตามการจ่าย
          และหลักฐานสลิปในที่เดียว
        </p>
      </div>

      <Card className="w-full max-w-sm">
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

      <p className="max-w-sm text-center text-xs text-muted-foreground">
        การเข้าสู่ระบบถือว่าคุณรับทราบว่าระบบจะขอให้ยืนยันตัวตนและยินยอมนโยบายความเป็นส่วนตัว
        (PDPA) ในขั้นตอนถัดไป
      </p>
    </main>
  );
}
