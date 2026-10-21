import { SearchIcon, UsersIcon, XIcon } from "lucide-react";
import { requireCohortAdminPage } from "@/lib/auth/page-session";
import Link from "next/link";
import { EmptyState } from "@/components/ui/empty-state";
import { StudentRecordStatusBadge } from "@/components/ui/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { dbConnect } from "@/lib/db/connect";
import { StudentRecordModel, UserModel } from "@/lib/db/models";
import type { StudentRecordStatus } from "@/lib/constants";
import { AdminPage } from "@/components/admin-ui/admin-page";
import { AdminPageHeader } from "@/components/admin-ui/page-header";
import { DataPanel } from "@/components/admin-ui/data-panel";
import { RowCard, RowCardList } from "@/components/admin-ui/responsive-rows";
import { getSettings } from "@/lib/settings/get-settings";
import { formatCohortLabel } from "@/lib/cohorts/label";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function firstSearchValue(value?: string | string[]): string {
  return (Array.isArray(value) ? value[0] : value)?.trim().slice(0, 100) ?? "";
}

export default async function AdminStudentsPage({
  params,
  searchParams,
}: {
  params: Promise<{ cohort: string }>;
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  const { cohort: cohortCode } = await params;
  const { user: admin, cohort, groupId } = await requireCohortAdminPage(cohortCode);
  const queryParams = await searchParams;
  const searchQuery = firstSearchValue(queryParams.q);
  const searchRegex = searchQuery ? new RegExp(escapeRegExp(searchQuery), "i") : null;
  const studentFilter: Record<string, unknown> = { groupId };

  await dbConnect();
  if (searchRegex) {
    const linkedUserIds = await UserModel.find({
      groupId,
      status: "active",
      $or: [{ name: searchRegex }, { email: searchRegex }],
    }).distinct("_id");
    studentFilter.$or = [
      { studentId: searchRegex },
      { fullName: searchRegex },
      { nickname: searchRegex },
      { rosterEmail: searchRegex },
      { linkedUserId: { $in: linkedUserIds } },
    ];
  }

  const [students, totalStudentCount, settings] = await Promise.all([
    StudentRecordModel.find(studentFilter)
      .sort({ studentId: 1 })
      .populate("linkedUserId", "name email")
      .lean(),
    StudentRecordModel.countDocuments({ groupId }),
    getSettings(),
  ]);
  const scope = {
    kind: "cohort" as const,
    cohortCode: cohort.cohortCode,
    label: formatCohortLabel(cohort, settings.currentAcademicYear),
    status: cohort.status,
  };
  const manageHref = `/admin/system/students?cohort=${encodeURIComponent(cohort.cohortCode)}`;

  return (
    <AdminPage>
      <AdminPageHeader
        scope={scope}
        crumbs={admin.isSuperAdmin ? [{ href: "/admin", label: "ทุกรุ่น" }] : undefined}
        title="รายชื่อนักศึกษา"
        description={`ข้อมูลรายชื่อและสิทธิ์การเก็บเงินของรุ่น ${cohort.cohortCode}`}
        actions={admin.isSuperAdmin ? (
          <Link href={manageHref} className={cn(buttonVariants({ variant: "outline" }))}>จัดการในนักศึกษาทั้งหมด</Link>
        ) : undefined}
      />

      <form
        method="GET"
        action={`/admin/${cohort.cohortCode}/students`}
        role="search"
        className="sticky top-[calc(var(--admin-topbar-h)+0.5rem)] z-30 -mx-4 flex items-center gap-2 border-y border-border bg-background/95 px-4 py-2 backdrop-blur-sm sm:-mx-6 sm:px-6"
      >
        <label htmlFor="cohort-student-search" className="sr-only">ค้นหาชื่อ รหัสนักศึกษา หรืออีเมล</label>
        <Input
          key={searchQuery}
          id="cohort-student-search"
          name="q"
          type="search"
          defaultValue={searchQuery}
          placeholder="ค้นหาชื่อ รหัส หรืออีเมล"
          className="flex-1"
        />
        <Button type="submit" size="icon" variant="outline" aria-label="ค้นหา">
          <SearchIcon aria-hidden />
        </Button>
        {searchQuery && (
          <Link
            href={`/admin/${cohort.cohortCode}/students`}
            className={buttonVariants({ variant: "outline", size: "icon" })}
            aria-label="ล้างคำค้น"
          >
            <XIcon aria-hidden />
          </Link>
        )}
        <p role="status" aria-live="polite" className="sr-only">
          พบ {students.length.toLocaleString("th-TH")} จาก {totalStudentCount.toLocaleString("th-TH")} ระเบียน
        </p>
      </form>

      <DataPanel
        title={`นักศึกษารุ่น ${cohort.cohortCode}`}
        count={students.length}
        description={searchQuery
          ? `ผลการค้นหา “${searchQuery}” · พบ ${students.length.toLocaleString("th-TH")} จาก ${totalStudentCount.toLocaleString("th-TH")} ระเบียน`
          : "สมาชิกใช้งานได้เมื่อเข้าสู่ระบบและเชื่อมบัญชี"}
        footer={`เฉพาะรุ่น ${cohort.cohortCode} · รายชื่อนี้เป็นข้อมูลอ่านอย่างเดียว`}
      >
        {students.length === 0 ? (
          <EmptyState
            icon={UsersIcon}
            title={searchQuery ? "ไม่พบรายชื่อนักศึกษาที่ตรงกับคำค้น" : "ยังไม่มีรายชื่อนักศึกษาในรุ่นนี้"}
            description={searchQuery ? "ลองค้นหาด้วยชื่อ รหัสนักศึกษา หรืออีเมลอีกครั้ง" : undefined}
            action={searchQuery ? <Link href={`/admin/${cohort.cohortCode}/students`} className={buttonVariants({ variant: "outline" })}>ล้างคำค้น</Link> : undefined}
          />
        ) : (
          <>
            <div className="hidden @4xl/page:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>รหัสนักศึกษา</TableHead>
                    <TableHead>ชื่อ-นามสกุล</TableHead>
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
                        <TableCell className="font-mono text-body-sm">{student.studentId}</TableCell>
                        <TableCell>
                          <span className="font-medium">{student.fullName}</span>
                          {student.nickname && <span className="ml-1 text-caption text-subtle-foreground">({student.nickname})</span>}
                          {student.rosterEmail && <p className="text-caption text-subtle-foreground">{student.rosterEmail}</p>}
                        </TableCell>
                        <TableCell><StudentRecordStatusBadge status={student.status as StudentRecordStatus} /></TableCell>
                        <TableCell>
                          {linkedUser ? (
                            <div className="flex flex-col">
                              <span>{linkedUser.name}</span>
                              <span className="text-caption text-subtle-foreground">{linkedUser.email}</span>
                            </div>
                          ) : <span className="text-subtle-foreground">—</span>}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
            <RowCardList className="@4xl/page:hidden">
              {students.map((student) => {
                const linkedUser = student.linkedUserId as unknown as
                  | { name?: string; email?: string }
                  | null
                  | undefined;
                return (
                  <RowCard
                    key={String(student._id)}
                    title={student.fullName}
                    subtitle={(
                      <div className="flex flex-col gap-0.5">
                        <span className="font-mono text-body-sm text-foreground">รหัสนักศึกษา {student.studentId}</span>
                        {student.nickname && <span>ชื่อเล่น {student.nickname}</span>}
                        {student.rosterEmail && <span>{student.rosterEmail}</span>}
                      </div>
                    )}
                    status={<StudentRecordStatusBadge status={student.status as StudentRecordStatus} />}
                  >
                    <div className="flex flex-col gap-1 text-body-sm">
                      <span className="text-caption text-subtle-foreground">บัญชีที่เชื่อม</span>
                      {linkedUser ? <><span>{linkedUser.name}</span><span className="text-caption text-subtle-foreground">{linkedUser.email}</span></> : <span className="text-subtle-foreground">ยังไม่มีบัญชีที่เชื่อม</span>}
                    </div>
                  </RowCard>
                );
              })}
            </RowCardList>
          </>
        )}
      </DataPanel>
    </AdminPage>
  );
}
