import type { Metadata } from "next";
import Link from "next/link";
import { SearchIcon, UsersIcon, XIcon } from "lucide-react";
import { requireCohortAdminPage } from "@/lib/auth/page-session";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { MoneyAmount } from "@/components/ui/money-amount";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { RoleToggleDialog } from "@/components/admin/role-toggle-dialog";
import { LinkStudentRecordDialog, type LinkableStudentRecord } from "@/components/admin/link-student-record-dialog";
import { dbConnect } from "@/lib/db/connect";
import { StudentRecordModel, UserModel } from "@/lib/db/models";
import { getCohortSettings } from "@/lib/cohorts";
import { cn } from "@/lib/utils";
import { AdminPage } from "@/components/admin-ui/admin-page";
import { AdminPageHeader } from "@/components/admin-ui/page-header";
import { DataPanel } from "@/components/admin-ui/data-panel";
import { RowCard, RowCardList } from "@/components/admin-ui/responsive-rows";
import { getSettings } from "@/lib/settings/get-settings";
import { formatCohortLabel } from "@/lib/cohorts/label";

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

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function firstSearchValue(value?: string | string[]): string {
  return (Array.isArray(value) ? value[0] : value)?.trim().slice(0, 100) ?? "";
}

export const metadata: Metadata = {
  title: "สมาชิกรุ่น",
};

export default async function AdminMembersPage({
  params,
  searchParams,
}: {
  params: Promise<{ cohort: string }>;
  searchParams: Promise<{ error?: string | string[]; q?: string | string[] }>;
}) {
  const { cohort: cohortCode } = await params;
  const { user: admin, cohort, groupId } = await requireCohortAdminPage(cohortCode);
  const queryParams = await searchParams;
  const error = firstSearchValue(queryParams.error);
  const searchQuery = firstSearchValue(queryParams.q);
  const searchRegex = searchQuery ? new RegExp(escapeRegExp(searchQuery), "i") : null;
  const unfilteredActiveUsersQuery = searchRegex
    ? null
    : UserModel.find({ status: "active", groupId })
        .sort({ name: 1 })
        .populate("studentRecordId", "studentId")
        .lean();

  await dbConnect();
  const [matchingStudentRecordIds, availableRecordDocs, cohortSettings, settings, totalMemberCount, unfilteredActiveUsers] = await Promise.all([
    searchRegex
      ? StudentRecordModel.find({ groupId, studentId: searchRegex }).distinct("_id")
      : Promise.resolve([]),
    admin.isSuperAdmin
      ? StudentRecordModel.find(
          { groupId, status: "available", linkedUserId: null },
          { studentId: 1, fullName: 1, rosterEmail: 1 }
        ).sort({ studentId: 1 }).lean()
      : Promise.resolve([]),
    getCohortSettings(groupId),
    getSettings(),
    UserModel.countDocuments({ status: "active", groupId }),
    unfilteredActiveUsersQuery ?? Promise.resolve(null),
  ]);

  const userFilter: Record<string, unknown> = { status: "active", groupId };
  if (searchRegex) {
    userFilter.$or = [
      { name: searchRegex },
      { email: searchRegex },
      { studentRecordId: { $in: matchingStudentRecordIds } },
    ];
  }
  const activeUsers = unfilteredActiveUsers ?? await UserModel.find(userFilter)
    .sort({ name: 1 })
    .populate("studentRecordId", "studentId")
    .lean();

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
  const scope = {
    kind: "cohort" as const,
    cohortCode: cohort.cohortCode,
    label: formatCohortLabel(cohort, settings.currentAcademicYear),
    status: cohort.status,
  };

  return (
    <AdminPage>
      <AdminPageHeader
        scope={scope}
        crumbs={admin.isSuperAdmin ? [{ href: "/admin", label: "ทุกรุ่น" }] : undefined}
        title="สมาชิก"
      />

      {error && <Alert variant="destructive" role="alert"><AlertDescription>{ERROR_MESSAGES[error] ?? "เกิดข้อผิดพลาด กรุณาลองใหม่"}</AlertDescription></Alert>}

      {unlinkedUsers.length > 0 && (
        <Alert>
          <AlertDescription className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>{unlinkedUsers.length.toLocaleString("th-TH")} คนยังไม่เชื่อมรหัสนักศึกษา จึงยังเก็บเงินไม่ได้</span>
            {cohortSettings.includeAdminsInCollections && <span>แม้เปิดตั้งค่าให้รวมแอดมินแล้ว</span>}
            {admin.isSuperAdmin ? (
              <Link href="#member-list" className="inline-flex min-h-11 items-center underline underline-offset-2">เชื่อมจากรายชื่อสมาชิก</Link>
            ) : (
              <span>ให้แอดมินระบบเชื่อมรหัสก่อน</span>
            )}
          </AlertDescription>
        </Alert>
      )}

      <form
        method="GET"
        action={`${cohortPath}/members`}
        role="search"
        className="sticky top-[calc(var(--admin-topbar-h)+0.5rem)] z-30 -mx-4 flex items-center gap-2 border-y border-border bg-background/95 px-4 py-2 backdrop-blur-sm sm:-mx-6 sm:px-6"
      >
        <label htmlFor="member-search" className="sr-only">ค้นหาชื่อ รหัสนักศึกษา หรืออีเมล</label>
        <Input
          key={searchQuery}
          id="member-search"
          name="q"
          type="search"
          defaultValue={searchQuery}
          placeholder="พิมพ์ชื่อ รหัส หรืออีเมล"
          className="flex-1"
        />
        <Button type="submit" size="icon" variant="outline" aria-label="ค้นหา">
          <SearchIcon aria-hidden />
        </Button>
        {searchQuery && (
          <Link
            href={`${cohortPath}/members`}
            className={buttonVariants({ variant: "outline", size: "icon" })}
            aria-label="ล้างคำค้น"
          >
            <XIcon aria-hidden />
          </Link>
        )}
        <p role="status" aria-live="polite" className="sr-only">
          พบ {memberRows.length.toLocaleString("th-TH")} จาก {totalMemberCount.toLocaleString("th-TH")} คน
        </p>
      </form>

      <DataPanel
        id="member-list"
        title="สมาชิกที่ใช้งานอยู่"
        count={searchQuery ? undefined : memberRows.length}
        description={searchQuery
          ? `ผลการค้นหา “${searchQuery}” · พบ ${memberRows.length.toLocaleString("th-TH")} จาก ${totalMemberCount.toLocaleString("th-TH")} คน`
          : "ค่าบวกคือเครดิต ค่าลบคือยอดค้าง"}
      >
        {memberRows.length === 0 ? (
          <EmptyState
            icon={UsersIcon}
            title={searchQuery ? "ไม่พบสมาชิกที่ตรงกับคำค้น" : "ยังไม่มีสมาชิกที่ใช้งานอยู่"}
            description={searchQuery ? "ลองค้นชื่อ รหัส หรืออีเมลอีกครั้ง" : undefined}
            action={searchQuery ? <Link href={`${cohortPath}/members`} className={buttonVariants({ variant: "outline" })}>ล้างคำค้น</Link> : undefined}
          />
        ) : (
          <>
            <div className="hidden @4xl/page:block">
              <MembersTable rows={memberRows} availableRecords={availableRecords} isSuperAdmin={admin.isSuperAdmin} cohortPath={cohortPath} cohortCode={cohort.cohortCode} />
            </div>
            <RowCardList className="@4xl/page:hidden">
              {memberRows.map((member) => (
                <RowCard
                  key={member.id}
                  title={member.name}
                  subtitle={(
                    <div className="flex flex-col gap-0.5">
                      {member.studentId
                        ? <span className="font-mono text-body-sm text-foreground">รหัสนักศึกษา {member.studentId}</span>
                        : <span><Badge variant="warning">ยังไม่เชื่อมรหัสนักศึกษา</Badge></span>}
                      <span>{member.email}</span>
                    </div>
                  )}
                  status={<RoleBadge member={member} />}
                  amount={<MoneyAmount satang={member.balanceSatang} />}
                  className={member.balanceSatang < 0 ? "[&_.font-money]:text-destructive" : undefined}
                >
                  <MemberActions member={member} availableRecords={availableRecords} isSuperAdmin={admin.isSuperAdmin} cohortPath={cohortPath} cohortCode={cohort.cohortCode} />
                </RowCard>
              ))}
            </RowCardList>
          </>
        )}
      </DataPanel>
    </AdminPage>
  );
}

function RoleBadge({ member }: { member: MemberRow }) {
  return (
    <Badge variant={member.isSuperAdmin || member.isGroupAdmin ? "default" : "outline"}>
      {member.isSuperAdmin ? "แอดมินระบบ" : member.isGroupAdmin ? "แอดมินรุ่น" : "สมาชิก"}
    </Badge>
  );
}

function MemberActions({
  member,
  availableRecords,
  isSuperAdmin,
  cohortPath,
  cohortCode,
}: {
  member: MemberRow;
  availableRecords: LinkableStudentRecord[];
  isSuperAdmin: boolean;
  cohortPath: string;
  cohortCode: string;
}) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {!member.studentId && isSuperAdmin && (
        <LinkStudentRecordDialog userId={member.id} userName={member.name} userEmail={member.email} availableRecords={availableRecords} />
      )}
      <Link href={`${cohortPath}/members/${member.id}`} className={cn(buttonVariants({ size: "sm", variant: "outline" }))}>ยอดคงเหลือ</Link>
      {isSuperAdmin && !member.isSuperAdmin && (
        <RoleToggleDialog userId={member.id} userName={member.name} isGroupAdmin={member.isGroupAdmin} cohortCode={cohortCode} />
      )}
    </div>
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
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>สมาชิก</TableHead>
          <TableHead>รหัสนักศึกษา</TableHead>
          <TableHead>บทบาท</TableHead>
          <TableHead className="text-right">ยอดคงเหลือ</TableHead>
          <TableHead className="text-right">การดำเนินการ</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((member) => (
          <TableRow key={member.id}>
            <TableCell>
              <div className="flex flex-col">
                <span className="font-medium">{member.name}</span>
                <span className="text-caption text-subtle-foreground">{member.email}</span>
              </div>
            </TableCell>
            <TableCell>{member.studentId ?? <Badge variant="warning">ยังไม่เชื่อม — ไม่ถูกเรียกเก็บเงิน</Badge>}</TableCell>
            <TableCell><RoleBadge member={member} /></TableCell>
            <TableCell className={cn("text-right", member.balanceSatang < 0 && "text-destructive")}><MoneyAmount satang={member.balanceSatang} /></TableCell>
            <TableCell className="text-right">
              <MemberActions member={member} availableRecords={availableRecords} isSuperAdmin={isSuperAdmin} cohortPath={cohortPath} cohortCode={cohortCode} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
