import { requireLegacyAdminCohortPage } from "@/lib/auth/page-session";
import { StudentRecordStatusBadge } from "@/components/ui/status-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AddStudentDialog } from "@/components/admin/add-student-dialog";
import { EditStudentDialog } from "@/components/admin/edit-student-dialog";
import { ToggleStudentStatusDialog } from "@/components/admin/toggle-student-status-dialog";
import { CsvImportDialog } from "@/components/admin/csv-import-dialog";
import { dbConnect } from "@/lib/db/connect";
import { StudentRecordModel } from "@/lib/db/models";
import type { StudentRecordStatus } from "@/lib/constants";

const ERROR_MESSAGES: Record<string, string> = {
  "invalid-student-id": "รหัสนักศึกษาต้องเป็นตัวเลข 11 หลัก",
  "missing-full-name": "กรุณาระบุชื่อ-นามสกุล",
  "duplicate-student-id": "รหัสนักศึกษานี้มีอยู่ในระบบแล้ว",
  "not-found": "ไม่พบข้อมูลนักศึกษา",
};

export default async function AdminStudentsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; import?: string }>;
}) {
  const { user, cohort, groupId } = await requireLegacyAdminCohortPage();
  const { error, import: importParam } = await searchParams;

  await dbConnect();
  const students = await StudentRecordModel.find({ groupId })
    .sort({ studentId: 1 })
    .populate("linkedUserId", "name email")
    .lean();

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-heading text-h2 text-foreground">รายชื่อนักศึกษา</h1>
        {user.isSuperAdmin && (
          <div className="flex gap-2">
            <CsvImportDialog initialOpen={importParam === "1"} />
            <AddStudentDialog />
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {ERROR_MESSAGES[error] ?? "เกิดข้อผิดพลาด กรุณาลองใหม่"}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>นักศึกษารุ่น {cohort.cohortCode} ({students.length})</CardTitle>
          <CardDescription>ข้อมูลนี้เป็นข้อมูลสิทธิ์การเก็บเงินเท่านั้น สมาชิกจะใช้งานได้จริงเมื่อเข้าสู่ระบบและเชื่อมบัญชี</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>รหัสนักศึกษา</TableHead>
                <TableHead>ชื่อ-นามสกุล</TableHead>
                <TableHead>อีเมล</TableHead>
                <TableHead>สถานะ</TableHead>
                <TableHead>บัญชีที่เชื่อม</TableHead>
                {user.isSuperAdmin && <TableHead className="text-right">การดำเนินการ</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {students.map((student) => {
                const linkedUser = student.linkedUserId as unknown as
                  | { name?: string; email?: string }
                  | null
                  | undefined;
                return (
                  <TableRow key={String(student._id)}>
                    <TableCell>{student.studentId}</TableCell>
                    <TableCell>
                      {student.fullName}
                      {student.nickname && (
                        <span className="ml-1 text-sm text-muted-foreground">({student.nickname})</span>
                      )}
                    </TableCell>
                    <TableCell>{student.rosterEmail ?? "-"}</TableCell>
                    <TableCell>
                      <StudentRecordStatusBadge status={student.status as StudentRecordStatus} />
                    </TableCell>
                    <TableCell>
                      {linkedUser ? (
                        <span className="text-sm">
                          {linkedUser.name}
                          <span className="text-muted-foreground"> ({linkedUser.email})</span>
                        </span>
                      ) : (
                        <span className="text-sm text-muted-foreground">-</span>
                      )}
                    </TableCell>
                    {user.isSuperAdmin && (
                      <TableCell>
                        <div className="flex justify-end gap-2">
                          <EditStudentDialog
                            studentRecordId={String(student._id)}
                            studentId={student.studentId}
                            fullName={student.fullName}
                            nickname={student.nickname ?? null}
                            rosterEmail={student.rosterEmail ?? null}
                            status={student.status as StudentRecordStatus}
                          />
                          <ToggleStudentStatusDialog
                            studentRecordId={String(student._id)}
                            fullName={student.fullName}
                            status={student.status as StudentRecordStatus}
                          />
                        </div>
                      </TableCell>
                    )}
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
