import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { dbConnect } from "@/lib/db/connect";
import { UserModel } from "@/lib/db/models";
import { cn } from "@/lib/utils";

export default async function AdminDashboardPage() {
  await dbConnect();
  const pendingCount = await UserModel.countDocuments({ status: "pending" });

  return (
    <main className="flex flex-1 flex-col gap-4 px-4 py-6">
      <h1 className="text-xl font-semibold">แดชบอร์ดแอดมิน</h1>

      <Card>
        <CardHeader>
          <CardTitle>ผู้ใช้รอตรวจสอบ</CardTitle>
          <CardDescription>บัญชีที่รอการอนุมัติเชื่อมรหัสนักศึกษา</CardDescription>
        </CardHeader>
        <CardContent className="flex items-center justify-between gap-4">
          <p className="text-3xl font-bold">{pendingCount}</p>
          <Link href="/admin/pending" className={cn(buttonVariants())}>ไปที่คิวตรวจสอบ</Link>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>จัดการสมาชิก</CardTitle>
          <CardDescription>ให้/ถอดสิทธิ์แอดมินของสมาชิกที่ใช้งานอยู่</CardDescription>
        </CardHeader>
        <CardContent>
          <Link href="/admin/members" className={cn(buttonVariants({ variant: "outline" }))}>
            จัดการสมาชิก
          </Link>
        </CardContent>
      </Card>
    </main>
  );
}
