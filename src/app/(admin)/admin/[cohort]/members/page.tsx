import Link from "next/link";
import { UsersIcon } from "lucide-react";
import { requireCohortAdminPage } from "@/lib/auth/page-session";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { MoneyAmount } from "@/components/ui/money-amount";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { RoleToggleDialog } from "@/components/admin/role-toggle-dialog";
import { LinkStudentRecordDialog, type LinkableStudentRecord } from "@/components/admin/link-student-record-dialog";
import { dbConnect } from "@/lib/db/connect";
import { StudentRecordModel, UserModel } from "@/lib/db/models";
import { getCohortSettings } from "@/lib/cohorts";
import { cn } from "@/lib/utils";
import { ArchivedCohortBanner } from "@/components/cohort/archived-cohort-banner";

const ERROR_MESSAGES: Record<string, string> = {
  "invalid-role": "บทบาทไม่ถูกต้อง",
  "not-active": "ผู้ใช้รายนี้ไม่ได้อยู่ในสถานะใช้งานอยู่",
  "last-admin": "ไม่สามารถถอดสิทธิ์แอดมินคนสุดท้ายได้ ต้องมีแอดมินอย่างน้อย 1 คนเสมอ",
  "invalid-student-record": "รหัสนักศึกษาที่เลือกไม่ถูกต้อง",
  "already-has-student-record": "ผู้ใช้รายนี้เชื่อมรหัสนักศึกษาไว้แล้ว",
  "student-record-unavailable": "รหัสนักศึกษานี้ถูกใช้ไปแล้วหรือถูกปิดใช้งาน กรุณาเลือกรหัสอื่น",
};

type MemberRow = {
  id: string;
  name: string;
  email: string;
  studentId: string | null;
  isSuperAdmin: boolean;
  isGroupAdmin: boolean;
  balanceSatang: number;
};

export default async function AdminMembersPage({
  params,
  searchParams,
}: {
  params: Promise<{ cohort: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { cohort: cohortCode } = await params;
  const { user: admin, cohort, groupId } = await requireCohortAdminPage(cohortCode);
  const { error } = await searchParams;

  await dbConnect();
  const [activeUsers, availableRecordDocs, cohortSettings] = await Promise.all([
    UserModel.find({ status: "active", groupId })
      .sort({ name: 1 })
      .populate("studentRecordId", "studentId")
      .lean(),
    admin.isSuperAdmin
      ? StudentRecordModel.find(
          { groupId, status: "available", linkedUserId: null },
          { studentId: 1, fullName: 1, rosterEmail: 1 }
        ).sort({ studentId: 1 }).lean()
      : Promise.resolve([]),
    getCohortSettings(groupId),
  ]);

  const memberRows: MemberRow[] = activeUsers.map((user) => ({
    id: String(user._id),
    name: user.name,
    email: user.email,
    studentId: (user.studentRecordId as unknown as { studentId: string } | null)?.studentId ?? null,
    isSuperAdmin: user.isSuperAdmin,
    isGroupAdmin: user.isGroupAdmin,
    balanceSatang: user.balanceSatang,
  }));

  const availableRecords: LinkableStudentRecord[] = availableRecordDocs.map((record) => ({
    id: String(record._id),
    studentId: record.studentId,
    fullName: record.fullName,
    rosterEmail: record.rosterEmail ?? null,
  }));
  const unlinkedUsers = memberRows.filter((member) => !member.studentId);
  const cohortPath = `/admin/${cohort.cohortCode}`;

  // Pending onboarding review moved to /admin/system/pending; it stays outside this cohort page.
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8">
      <ArchivedCohortBanner status={cohort.status} />
      <div className="flex flex-col gap-1">
        <h1 className="font-heading text-h2 text-foreground">สมาชิกในรุ่น {cohort.cohortCode}</h1>
        <p className="text-body-sm text-subtle-foreground">ดูสมาชิกและยอดคงเหลือของรุ่นนี้</p>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {ERROR_MESSAGES[error] ?? "เกิดข้อผิดพลาด กรุณาลองใหม่"}
        </div>
      )}

      {unlinkedUsers.length > 0 && (
        <Alert>
          <AlertDescription>
            มีผู้ใช้ {unlinkedUsers.length} คนที่ยังไม่ได้เชื่อมรหัสนักศึกษา (
            {unlinkedUsers.map((member) => member.name).join(", ")}) จึงยังไม่ถูกรวมในรายการเก็บเงินใด ๆ
            {cohortSettings.includeAdminsInCollections
              ? " แม้จะเปิด “รวมแอดมินในรายการเก็บเงิน” ไว้แล้วก็ตาม"
              : ""}{" "}
            {admin.isSuperAdmin
              ? "เชื่อมรหัสนักศึกษาจากตารางด้านล่างเพื่อให้สมาชิกถูกรวมในรายการใหม่"
              : "ให้ Super admin เชื่อมรหัสนักศึกษาเพื่อให้สมาชิกถูกรวมในรายการใหม่"}
          </AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>สมาชิกที่ใช้งานอยู่ ({memberRows.length})</CardTitle>
          <CardDescription>ยอดคงเหลือและสถานะสมาชิกของรุ่นนี้</CardDescription>
        </CardHeader>
        <CardContent>
          <MembersTable
            rows={memberRows}
            availableRecords={availableRecords}
            isSuperAdmin={admin.isSuperAdmin}
            cohortPath={cohortPath}
            cohortCode={cohort.cohortCode}
          />
        </CardContent>
      </Card>
    </main>
  );
}

function MembersTable({
  rows,
  availableRecords,
  isSuperAdmin,
  cohortPath,
  cohortCode,
}: {
  rows: MemberRow[];
  availableRecords: LinkableStudentRecord[];
  isSuperAdmin: boolean;
  cohortPath: string;
  cohortCode: string;
}) {
  if (rows.length === 0) {
    return (
      <EmptyState
        icon={UsersIcon}
        title="ยังไม่มีสมาชิกที่ใช้งานอยู่"
        description="สมาชิกที่เชื่อมกับรุ่นนี้จะแสดงที่นี่"
      />
    );
  }

  return (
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
        {rows.map((member) => (
          <TableRow key={member.id}>
            <TableCell>{member.name}</TableCell>
            <TableCell>{member.email}</TableCell>
            <TableCell>
              {member.studentId ?? <Badge variant="destructive">ยังไม่เชื่อม — ไม่ถูกเรียกเก็บเงิน</Badge>}
            </TableCell>
            <TableCell>
              <Badge variant={member.isSuperAdmin || member.isGroupAdmin ? "default" : "outline"}>
                {member.isSuperAdmin ? "Super admin" : member.isGroupAdmin ? "Group admin" : "สมาชิก"}
              </Badge>
            </TableCell>
            <TableCell className={member.balanceSatang < 0 ? "text-destructive" : ""}>
              <MoneyAmount satang={member.balanceSatang} />
            </TableCell>
            <TableCell>
              <div className="flex justify-end gap-2">
                {!member.studentId && isSuperAdmin && (
                  <LinkStudentRecordDialog
                    userId={member.id}
                    userName={member.name}
                    userEmail={member.email}
                    availableRecords={availableRecords}
                  />
                )}
                <Link
                  href={`${cohortPath}/members/${member.id}`}
                  className={cn(buttonVariants({ size: "sm", variant: "outline" }))}
                >
                  ยอดคงเหลือ
                </Link>
                {isSuperAdmin && !member.isSuperAdmin && (
                  <RoleToggleDialog
                    userId={member.id}
                    userName={member.name}
                    isGroupAdmin={member.isGroupAdmin}
                    cohortCode={cohortCode}
                  />
                )}
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
