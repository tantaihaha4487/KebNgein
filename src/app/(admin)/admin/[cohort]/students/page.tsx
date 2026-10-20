import { UsersIcon } from "lucide-react";
import { requireCohortAdminPage } from "@/lib/auth/page-session";
import { EmptyState } from "@/components/ui/empty-state";
import { StudentRecordStatusBadge } from "@/components/ui/status-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { dbConnect } from "@/lib/db/connect";
import { StudentRecordModel } from "@/lib/db/models";
import type { StudentRecordStatus } from "@/lib/constants";
import Link from "next/link";
import { ArchivedCohortBanner } from "@/components/cohort/archived-cohort-banner";

export default async function AdminStudentsPage({ params }: { params: Promise<{ cohort: string }> }) {
  const { cohort: cohortCode } = await params;
  const { user: admin, cohort, groupId } = await requireCohortAdminPage(cohortCode);

  await dbConnect();
  const students = await StudentRecordModel.find({ groupId })
    .sort({ studentId: 1 })
    .populate("linkedUserId", "name email")
    .lean();

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8">
      <ArchivedCohortBanner status={cohort.status} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-heading text-h2 text-foreground">รายชื่อนักศึกษา</h1>
        {admin.isSuperAdmin && (
          <Link
            href={`/admin/system/students?cohort=${encodeURIComponent(cohort.cohortCode)}`}
            className="inline-flex min-h-11 items-center text-body-sm font-medium text-accent underline-offset-4 hover:underline"
          >
            จัดการใน นักศึกษาทั้งหมด
          </Link>
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>นักศึกษารุ่น {cohort.cohortCode} ({students.length})</CardTitle>
          <CardDescription>ข้อมูลสิทธิ์การเก็บเงินของรุ่นนี้ สมาชิกใช้งานได้เมื่อเข้าสู่ระบบและเชื่อมบัญชี</CardDescription>
        </CardHeader>
        <CardContent>
          {students.length === 0 ? (
            <EmptyState icon={UsersIcon} title="ยังไม่มีรายชื่อนักศึกษาในรุ่นนี้" />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>รหัสนักศึกษา</TableHead>
                  <TableHead>ชื่อ-นามสกุล</TableHead>
                  <TableHead>อีเมล</TableHead>
                  <TableHead>สถานะ</TableHead>
                  <TableHead>บัญชีที่เชื่อม</TableHead>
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
