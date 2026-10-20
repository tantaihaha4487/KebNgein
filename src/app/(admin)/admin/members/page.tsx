import { requireSuperAdminPage } from "@/lib/auth/page-session";
import { resolveLegacyAdminCohort } from "@/lib/auth/legacy-cohort";
import Link from "next/link";
import { UserCheckIcon, UsersIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { MoneyAmount } from "@/components/ui/money-amount";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { MemberTabs, type MemberTab } from "@/components/admin/member-tabs";
import { ApproveUserDialog } from "@/components/admin/approve-user-dialog";
import { RejectUserDialog } from "@/components/admin/reject-user-dialog";
import { RoleToggleDialog } from "@/components/admin/role-toggle-dialog";
import { LinkStudentRecordDialog, type LinkableStudentRecord } from "@/components/admin/link-student-record-dialog";
import { dbConnect } from "@/lib/db/connect";
import { StudentRecordModel, UserModel } from "@/lib/db/models";
import { getCohortSettings } from "@/lib/cohorts";
import { formatDateTime } from "@/lib/format-date";
import type { UserRole } from "@/lib/constants";
import { cn } from "@/lib/utils";

// The union of the two maps this page used to have, back when the approval queue lived at
// its own route. Both tabs redirect back here, so both sets of errors land here too.
const ERROR_MESSAGES: Record<string, string> = {
  // Member actions
  "invalid-role": "บทบาทไม่ถูกต้อง",
  "not-active": "ผู้ใช้รายนี้ไม่ได้อยู่ในสถานะใช้งานอยู่",
  "last-admin": "ไม่สามารถถอดสิทธิ์แอดมินคนสุดท้ายได้ ต้องมีแอดมินอย่างน้อย 1 คนเสมอ",
  "invalid-student-record": "รหัสนักศึกษาที่เลือกไม่ถูกต้อง",
  "already-has-student-record": "ผู้ใช้รายนี้เชื่อมรหัสนักศึกษาไว้แล้ว",
  "student-record-unavailable": "รหัสนักศึกษานี้ถูกใช้ไปแล้วหรือถูกปิดใช้งาน กรุณาเลือกรหัสอื่น",
  // Approval-queue actions
  "invalid-student-id": "รหัสนักศึกษาไม่ถูกต้อง ต้องเป็นตัวเลข 11 หลัก",
  "not-pending": "ผู้ใช้รายนี้ไม่ได้อยู่ในสถานะรอตรวจสอบแล้ว",
  "record-lookup-failed": "ไม่สามารถสร้าง/ค้นหาข้อมูลนักศึกษาได้ กรุณาลองใหม่",
  "already-linked": "รหัสนักศึกษานี้ถูกเชื่อมกับบัญชีอื่นไปแล้ว กรุณาปฏิเสธหรือใช้รหัสอื่น",
  "reason-required": "กรุณาระบุเหตุผลในการปฏิเสธ",
};

type MemberRow = {
  id: string;
  name: string;
  email: string;
  studentId: string | null;
  role: UserRole;
  isSuperAdmin: boolean;
  isGroupAdmin: boolean;
  balanceSatang: number;
};

type PendingRow = {
  id: string;
  name: string;
  email: string;
  submittedStudentId: string | null;
  submittedCohortCode: string | null;
  createdAt: Date;
  hasConflict: boolean;
};

export default async function AdminMembersPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; error?: string }>;
}) {
  const admin = await requireSuperAdminPage();
  const cohort = await resolveLegacyAdminCohort(admin);
  const { tab: tabParam, error } = await searchParams;

  await dbConnect();
  const [activeUsers, pendingUsers, availableRecordDocs, cohortSettings] = await Promise.all([
    UserModel.find({ status: "active", groupId: cohort._id }).sort({ name: 1 }).populate("studentRecordId", "studentId").lean(),
    UserModel.find({ status: "pending" }).sort({ createdAt: 1 }).lean(),
    StudentRecordModel.find(
      { groupId: cohort._id, status: "available", linkedUserId: null },
      { studentId: 1, fullName: 1, rosterEmail: 1 }
    )
      .sort({ studentId: 1 })
      .lean(),
    getCohortSettings(cohort._id),
  ]);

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

  // With no explicit ?tab=, the queue surfaces itself when it has anything in it — it is the
  // only time-sensitive thing on this page, and someone is waiting on the other end of it.
  const tab: MemberTab =
    tabParam === "pending" || tabParam === "members"
      ? tabParam
      : pendingUsers.length > 0
        ? "pending"
        : "members";

  const memberRows: MemberRow[] = activeUsers.map((user) => ({
    id: String(user._id),
    name: user.name,
    email: user.email,
    studentId: (user.studentRecordId as unknown as { studentId: string } | null)?.studentId ?? null,
    role: user.isSuperAdmin || user.isGroupAdmin ? "admin" : "member",
    isSuperAdmin: user.isSuperAdmin,
    isGroupAdmin: user.isGroupAdmin,
    balanceSatang: user.balanceSatang,
  }));

  const pendingRows: PendingRow[] = pendingUsers.map((user) => ({
    id: String(user._id),
    name: user.name,
    email: user.email,
    submittedStudentId: user.submittedStudentId ?? null,
    submittedCohortCode: user.submittedCohortCode ?? user.submittedStudentId?.slice(0, 2) ?? null,
    createdAt: user.createdAt,
    hasConflict: Boolean(user.submittedStudentId && conflictingStudentIds.has(user.submittedStudentId)),
  }));

  const availableRecords: LinkableStudentRecord[] = availableRecordDocs.map((r) => ({
    id: String(r._id),
    studentId: r.studentId,
    fullName: r.fullName,
    rosterEmail: r.rosterEmail ?? null,
  }));

  // Requirement §8.1: no Student Record means not billable, whatever the admin-inclusion
  // setting says. That exclusion is otherwise invisible — the collection just silently
  // leaves them out — so it's called out here next to the action that fixes it.
  const unlinkedUsers = memberRows.filter((u) => !u.studentId);

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8">
      <div className="flex flex-col gap-1">
        <h1 className="font-heading text-h2 text-foreground">จัดการสมาชิก</h1>
        <p className="text-body-sm text-subtle-foreground">
          อนุมัติคำขอเข้าใช้งาน เชื่อมรหัสนักศึกษา และให้/ถอดสิทธิ์แอดมิน
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {ERROR_MESSAGES[error] ?? "เกิดข้อผิดพลาด กรุณาลองใหม่"}
        </div>
      )}

      <MemberTabs active={tab} memberCount={memberRows.length} pendingCount={pendingRows.length} />

      {tab === "members" ? (
        <>
          {unlinkedUsers.length > 0 && (
            <Alert>
              <AlertDescription>
                มีผู้ใช้ {unlinkedUsers.length} คนที่ยังไม่ได้เชื่อมรหัสนักศึกษา (
                {unlinkedUsers.map((u) => u.name).join(", ")}) จึงยังไม่ถูกรวมในรายการเก็บเงินใด ๆ
                {cohortSettings.includeAdminsInCollections
                  ? " แม้จะเปิด “รวมแอดมินในรายการเก็บเงิน” ไว้แล้วก็ตาม"
                  : ""}{" "}
                กด &ldquo;เชื่อมรหัสนักศึกษา&rdquo; ในตารางด้านล่างเพื่อให้ถูกเรียกเก็บเงินในรายการที่สร้างหลังจากนี้
              </AlertDescription>
            </Alert>
          )}

          <Card>
            <CardHeader>
              <CardTitle>สมาชิกที่ใช้งานอยู่ ({memberRows.length})</CardTitle>
              <CardDescription>กำหนดผู้ดูแลรุ่นให้สมาชิกที่มีรหัสนักศึกษาในรุ่นนี้</CardDescription>
            </CardHeader>
            <CardContent>
              <MembersTable
                rows={memberRows}
                availableRecords={availableRecords}
              />
            </CardContent>
          </Card>
        </>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>ผู้ใช้รอตรวจสอบ ({pendingRows.length})</CardTitle>
            <CardDescription>ตรวจสอบรหัสนักศึกษาที่ส่งมา แล้วอนุมัติหรือปฏิเสธพร้อมเหตุผล</CardDescription>
          </CardHeader>
          <CardContent>
            <PendingTable rows={pendingRows} />
          </CardContent>
        </Card>
      )}
    </main>
  );
}

function MembersTable({
  rows,
  availableRecords,
}: {
  rows: MemberRow[];
  availableRecords: LinkableStudentRecord[];
}) {
  if (rows.length === 0) {
    return (
      <EmptyState
        icon={UsersIcon}
        title="ยังไม่มีสมาชิกที่ใช้งานอยู่"
        description="เมื่ออนุมัติคำขอในแท็บ “รอตรวจสอบ” แล้ว สมาชิกจะปรากฏที่นี่"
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
        {rows.map((user) => (
          <TableRow key={user.id}>
            <TableCell>{user.name}</TableCell>
            <TableCell>{user.email}</TableCell>
            <TableCell>
              {user.studentId ?? (
                <Badge variant="destructive">ยังไม่เชื่อม — ไม่ถูกเรียกเก็บเงิน</Badge>
              )}
            </TableCell>
            <TableCell>
              <Badge variant={user.role === "admin" ? "default" : "outline"}>
                {user.role === "admin" ? "แอดมิน" : "สมาชิก"}
              </Badge>
            </TableCell>
            <TableCell className={user.balanceSatang < 0 ? "text-destructive" : ""}>
              <MoneyAmount satang={user.balanceSatang} />
            </TableCell>
            <TableCell>
              <div className="flex justify-end gap-2">
                {!user.studentId && (
                  <LinkStudentRecordDialog
                    userId={user.id}
                    userName={user.name}
                    userEmail={user.email}
                    availableRecords={availableRecords}
                  />
                )}
                <Link
                  href={`/admin/members/${user.id}`}
                  className={cn(buttonVariants({ size: "sm", variant: "outline" }))}
                >
                  ยอดคงเหลือ
                </Link>
                {!user.isSuperAdmin && (
                  <RoleToggleDialog
                    userId={user.id}
                    userName={user.name}
                    currentRole={user.isGroupAdmin ? "admin" : "member"}
                    disableRevoke={false}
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

function PendingTable({ rows }: { rows: PendingRow[] }) {
  if (rows.length === 0) {
    return (
      <EmptyState
        icon={UserCheckIcon}
        title="ไม่มีคำขอรอตรวจสอบ"
        description="คำขอเข้าใช้งานใหม่จะเข้ามาที่นี่ และจะขึ้นตัวเลขแจ้งเตือนบนเมนู “สมาชิก”"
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
          <TableHead>รุ่น</TableHead>
          <TableHead>ส่งเมื่อ</TableHead>
          <TableHead className="text-right">การดำเนินการ</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((user) => (
          <TableRow key={user.id}>
            <TableCell>{user.name}</TableCell>
            <TableCell>{user.email}</TableCell>
            <TableCell>
              <div className="flex items-center gap-2">
                <span>{user.submittedStudentId ?? "-"}</span>
                {user.hasConflict && <Badge variant="destructive">รหัสถูกใช้แล้ว</Badge>}
              </div>
            </TableCell>
            <TableCell>{user.submittedCohortCode ? `รุ่น ${user.submittedCohortCode}` : "-"}</TableCell>
            <TableCell>{formatDateTime(user.createdAt)}</TableCell>
            <TableCell>
              <div className="flex justify-end gap-2">
                {!user.hasConflict && (
                  <ApproveUserDialog
                    userId={user.id}
                    userName={user.name}
                    defaultStudentId={user.submittedStudentId ?? ""}
                  />
                )}
                <RejectUserDialog userId={user.id} userName={user.name} />
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
