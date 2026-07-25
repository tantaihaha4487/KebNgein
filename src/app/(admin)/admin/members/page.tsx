import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { RoleToggleDialog } from "@/components/admin/role-toggle-dialog";
import { dbConnect } from "@/lib/db/connect";
import { UserModel } from "@/lib/db/models";
import { formatBahtWithUnit } from "@/lib/validation/amount";
import { cn } from "@/lib/utils";

const ERROR_MESSAGES: Record<string, string> = {
  "invalid-role": "บทบาทไม่ถูกต้อง",
  "not-active": "ผู้ใช้รายนี้ไม่ได้อยู่ในสถานะใช้งานอยู่",
  "last-admin": "ไม่สามารถถอดสิทธิ์แอดมินคนสุดท้ายได้ ต้องมีแอดมินอย่างน้อย 1 คนเสมอ",
};

export default async function AdminMembersPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;

  await dbConnect();
  const activeUsers = await UserModel.find({ status: "active" }).sort({ name: 1 }).lean();
  const adminCount = activeUsers.filter((u) => u.role === "admin").length;

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8">
      <h1 className="font-heading text-h2 text-foreground">จัดการสมาชิก</h1>

      {error && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {ERROR_MESSAGES[error] ?? "เกิดข้อผิดพลาด กรุณาลองใหม่"}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>สมาชิกที่ใช้งานอยู่ ({activeUsers.length})</CardTitle>
          <CardDescription>ให้/ถอดสิทธิ์แอดมิน ระบบจะป้องกันไม่ให้ถอดสิทธิ์แอดมินคนสุดท้าย</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>ชื่อ</TableHead>
                <TableHead>อีเมล</TableHead>
                <TableHead>บทบาท</TableHead>
                <TableHead>ยอดคงเหลือ</TableHead>
                <TableHead className="text-right">การดำเนินการ</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {activeUsers.map((user) => (
                <TableRow key={String(user._id)}>
                  <TableCell>{user.name}</TableCell>
                  <TableCell>{user.email}</TableCell>
                  <TableCell>
                    <Badge variant={user.role === "admin" ? "default" : "outline"}>
                      {user.role === "admin" ? "แอดมิน" : "สมาชิก"}
                    </Badge>
                  </TableCell>
                  <TableCell className={user.balanceSatang < 0 ? "text-destructive" : ""}>
                    {formatBahtWithUnit(user.balanceSatang)}
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-2">
                      <Link href={`/admin/members/${user._id}`} className={cn(buttonVariants({ size: "sm", variant: "outline" }))}>
                        ยอดคงเหลือ
                      </Link>
                      <RoleToggleDialog
                        userId={String(user._id)}
                        userName={user.name}
                        currentRole={user.role}
                        disableRevoke={adminCount <= 1}
                      />
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </main>
  );
}
