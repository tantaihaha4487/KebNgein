import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ApproveUserDialog } from "@/components/admin/approve-user-dialog";
import { RejectUserDialog } from "@/components/admin/reject-user-dialog";
import { dbConnect } from "@/lib/db/connect";
import { StudentRecordModel, UserModel } from "@/lib/db/models";
import { formatDateTime } from "@/lib/format-date";

const ERROR_MESSAGES: Record<string, string> = {
  "invalid-student-id": "รหัสนักศึกษาไม่ถูกต้อง ต้องเป็นตัวเลข 11 หลัก",
  "not-pending": "ผู้ใช้รายนี้ไม่ได้อยู่ในสถานะรอตรวจสอบแล้ว",
  "record-lookup-failed": "ไม่สามารถสร้าง/ค้นหาข้อมูลนักศึกษาได้ กรุณาลองใหม่",
  "already-linked": "รหัสนักศึกษานี้ถูกเชื่อมกับบัญชีอื่นไปแล้ว กรุณาปฏิเสธหรือใช้รหัสอื่น",
  "reason-required": "กรุณาระบุเหตุผลในการปฏิเสธ",
};

export default async function AdminPendingQueuePage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;

  await dbConnect();
  const pendingUsers = await UserModel.find({ status: "pending" }).sort({ createdAt: 1 }).lean();

  const submittedIds = pendingUsers
    .map((u) => u.submittedStudentId)
    .filter((id): id is string => Boolean(id));
  const conflictingRecords = submittedIds.length
    ? await StudentRecordModel.find({
        studentId: { $in: submittedIds },
        linkedUserId: { $ne: null },
      }).lean()
    : [];
  const conflictingStudentIds = new Set(conflictingRecords.map((r) => r.studentId));

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8">
      <h1 className="font-heading text-h2 text-foreground">คิวรออนุมัติ</h1>

      {error && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {ERROR_MESSAGES[error] ?? "เกิดข้อผิดพลาด กรุณาลองใหม่"}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>ผู้ใช้รอตรวจสอบ ({pendingUsers.length})</CardTitle>
          <CardDescription>ตรวจสอบรหัสนักศึกษาที่ส่งมา แล้วอนุมัติหรือปฏิเสธพร้อมเหตุผล</CardDescription>
        </CardHeader>
        <CardContent>
          {pendingUsers.length === 0 ? (
            <p className="text-sm text-muted-foreground">ไม่มีผู้ใช้รอตรวจสอบในขณะนี้</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>ชื่อ</TableHead>
                  <TableHead>อีเมล</TableHead>
                  <TableHead>รหัสนักศึกษา</TableHead>
                  <TableHead>ส่งเมื่อ</TableHead>
                  <TableHead className="text-right">การดำเนินการ</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pendingUsers.map((user) => {
                  const hasConflict = Boolean(
                    user.submittedStudentId && conflictingStudentIds.has(user.submittedStudentId)
                  );
                  return (
                    <TableRow key={String(user._id)}>
                      <TableCell>{user.name}</TableCell>
                      <TableCell>{user.email}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <span>{user.submittedStudentId ?? "-"}</span>
                          {hasConflict && (
                            <Badge variant="destructive">รหัสถูกใช้แล้ว</Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>{formatDateTime(user.createdAt)}</TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-2">
                          {!hasConflict && (
                            <ApproveUserDialog
                              userId={String(user._id)}
                              userName={user.name}
                              defaultStudentId={user.submittedStudentId ?? ""}
                            />
                          )}
                          <RejectUserDialog userId={String(user._id)} userName={user.name} />
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
