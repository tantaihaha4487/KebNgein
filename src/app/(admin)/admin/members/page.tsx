import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { RoleToggleDialog } from "@/components/admin/role-toggle-dialog";
import { LinkStudentRecordDialog, type LinkableStudentRecord } from "@/components/admin/link-student-record-dialog";
import { dbConnect } from "@/lib/db/connect";
import { StudentRecordModel, UserModel } from "@/lib/db/models";
import { getSettings } from "@/lib/settings/get-settings";
import { formatBahtWithUnit } from "@/lib/validation/amount";
import { cn } from "@/lib/utils";

const ERROR_MESSAGES: Record<string, string> = {
  "invalid-role": "บทบาทไม่ถูกต้อง",
  "not-active": "ผู้ใช้รายนี้ไม่ได้อยู่ในสถานะใช้งานอยู่",
  "last-admin": "ไม่สามารถถอดสิทธิ์แอดมินคนสุดท้ายได้ ต้องมีแอดมินอย่างน้อย 1 คนเสมอ",
  "invalid-student-record": "รหัสนักศึกษาที่เลือกไม่ถูกต้อง",
  "already-has-student-record": "ผู้ใช้รายนี้เชื่อมรหัสนักศึกษาไว้แล้ว",
  "student-record-unavailable": "รหัสนักศึกษานี้ถูกใช้ไปแล้วหรือถูกปิดใช้งาน กรุณาเลือกรหัสอื่น",
};

export default async function AdminMembersPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;

  await dbConnect();
  const [activeUsers, availableRecordDocs, settings] = await Promise.all([
    UserModel.find({ status: "active" }).sort({ name: 1 }).populate("studentRecordId", "studentId").lean(),
    StudentRecordModel.find(
      { status: "available", linkedUserId: null },
      { studentId: 1, fullName: 1, rosterEmail: 1 }
    )
      .sort({ studentId: 1 })
      .lean(),
    getSettings(),
  ]);

  const adminCount = activeUsers.filter((u) => u.role === "admin").length;
  const availableRecords: LinkableStudentRecord[] = availableRecordDocs.map((r) => ({
    id: String(r._id),
    studentId: r.studentId,
    fullName: r.fullName,
    rosterEmail: r.rosterEmail ?? null,
  }));

  // Requirement §8.1: no Student Record means not billable, whatever the admin-inclusion
  // setting says. That exclusion is otherwise invisible — the collection just silently
  // leaves them out — so it's called out here next to the action that fixes it.
  const unlinkedUsers = activeUsers.filter((u) => !u.studentRecordId);

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8">
      <h1 className="font-heading text-h2 text-foreground">จัดการสมาชิก</h1>

      {error && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {ERROR_MESSAGES[error] ?? "เกิดข้อผิดพลาด กรุณาลองใหม่"}
        </div>
      )}

      {unlinkedUsers.length > 0 && (
        <Alert>
          <AlertDescription>
            มีผู้ใช้ {unlinkedUsers.length} คนที่ยังไม่ได้เชื่อมรหัสนักศึกษา (
            {unlinkedUsers.map((u) => u.name).join(", ")}) จึงยังไม่ถูกรวมในรายการเก็บเงินใด ๆ
            {settings.includeAdminsInCollections
              ? " แม้จะเปิด “รวมแอดมินในรายการเก็บเงิน” ไว้แล้วก็ตาม"
              : ""}{" "}
            กด &ldquo;เชื่อมรหัสนักศึกษา&rdquo; ในตารางด้านล่างเพื่อให้ถูกเรียกเก็บเงินในรายการที่สร้างหลังจากนี้
          </AlertDescription>
        </Alert>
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
                <TableHead>รหัสนักศึกษา</TableHead>
                <TableHead>บทบาท</TableHead>
                <TableHead>ยอดคงเหลือ</TableHead>
                <TableHead className="text-right">การดำเนินการ</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {activeUsers.map((user) => {
                const studentRecord = user.studentRecordId as unknown as { studentId: string } | null;
                return (
                  <TableRow key={String(user._id)}>
                    <TableCell>{user.name}</TableCell>
                    <TableCell>{user.email}</TableCell>
                    <TableCell>
                      {studentRecord ? (
                        studentRecord.studentId
                      ) : (
                        <Badge variant="destructive">ยังไม่เชื่อม — ไม่ถูกเรียกเก็บเงิน</Badge>
                      )}
                    </TableCell>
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
                        {!studentRecord && (
                          <LinkStudentRecordDialog
                            userId={String(user._id)}
                            userName={user.name}
                            userEmail={user.email}
                            availableRecords={availableRecords}
                          />
                        )}
                        <Link
                          href={`/admin/members/${user._id}`}
                          className={cn(buttonVariants({ size: "sm", variant: "outline" }))}
                        >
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
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </main>
  );
}
