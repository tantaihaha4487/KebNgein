import Link from "next/link";
import { CircleAlertIcon, CircleCheckIcon, UsersIcon } from "lucide-react";
import { requireSuperAdminPage } from "@/lib/auth/page-session";
import { AddStudentDialog } from "@/components/admin/add-student-dialog";
import { CsvImportDialog } from "@/components/admin/csv-import-dialog";
import { EditStudentDialog } from "@/components/admin/edit-student-dialog";
import { LinkStudentRecordDialog, type LinkableStudentRecord } from "@/components/admin/link-student-record-dialog";
import { ToggleStudentStatusDialog } from "@/components/admin/toggle-student-status-dialog";
import { MoveStudentDialog } from "@/components/system/move-student-dialog";
import { AdminPage } from "@/components/admin-ui/admin-page";
import { AdminPageHeader } from "@/components/admin-ui/page-header";
import { DataPanel } from "@/components/admin-ui/data-panel";
import { RowCard, RowCardList } from "@/components/admin-ui/responsive-rows";
import { CohortName } from "@/components/admin-ui/cohort-name";
import { AdminDataTable } from "@/components/admin-ui/admin-data-table";
import { AdminPagination } from "@/components/admin-ui/admin-pagination";
import { EmptyState } from "@/components/ui/empty-state";
import { StudentRecordStatusBadge } from "@/components/ui/status-badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { dbConnect } from "@/lib/db/connect";
import { CohortGroupModel, StudentRecordModel, UserModel } from "@/lib/db/models";
import { getSettings } from "@/lib/settings/get-settings";
import { cn } from "@/lib/utils";
import type { StudentRecordStatus } from "@/lib/constants";
import type { CohortAdminRow } from "@/components/system/cohort-manager";

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function firstSearchValue(value?: string | string[]): string {
  return (Array.isArray(value) ? value[0] : value)?.trim().slice(0, 100) ?? "";
}

function firstPageValue(value?: string | string[]): number {
  const parsed = Number.parseInt(Array.isArray(value) ? value[0] ?? "" : value ?? "", 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 1;
}

const STUDENTS_PAGE_SIZE = 20;

export default async function SystemStudentsPage({ searchParams }: {
  searchParams: Promise<{ cohort?: string | string[]; error?: string | string[]; page?: string | string[]; q?: string | string[] }>;
}) {
  await requireSuperAdminPage();
  const query = await searchParams;
  const filterCode = Array.isArray(query.cohort) ? query.cohort[0] : query.cohort ?? "";
  const searchQuery = firstSearchValue(query.q);
  const requestedPage = firstPageValue(query.page);
  const searchRegex = searchQuery ? new RegExp(escapeRegExp(searchQuery), "i") : null;
  await dbConnect();
  const [cohorts, settings] = await Promise.all([
    CohortGroupModel.find({}).sort({ cohortCode: 1 }).lean(),
    getSettings(),
  ]);
  const selectedCohort = cohorts.find((cohort) => cohort.cohortCode === filterCode);
  const recordFilter = filterCode ? (selectedCohort ? { groupId: selectedCohort._id } : { _id: { $exists: false } }) : {};
  const [linkedUserIds, totalRecordCount] = await Promise.all([
    searchRegex
      ? UserModel.find({
          $or: [{ email: searchRegex }, { name: searchRegex }],
          studentRecordId: { $exists: true, $ne: null },
          ...(selectedCohort ? { groupId: selectedCohort._id } : {}),
        }).distinct("_id")
      : Promise.resolve([]),
    StudentRecordModel.countDocuments(recordFilter),
  ]);
  const searchRecordFilter = searchRegex
    ? {
        ...recordFilter,
        $or: [
          { studentId: searchRegex },
          { fullName: searchRegex },
          { nickname: searchRegex },
          { rosterEmail: searchRegex },
          { linkedUserId: { $in: linkedUserIds } },
        ],
      }
    : recordFilter;
  const matchingRecordCount = await StudentRecordModel.countDocuments(searchRecordFilter);
  const pageCount = Math.max(1, Math.ceil(matchingRecordCount / STUDENTS_PAGE_SIZE));
  const currentPage = Math.min(requestedPage, pageCount);
  const [records, activeUnlinkedUsers, available] = await Promise.all([
    StudentRecordModel.find(searchRecordFilter)
      .sort({ studentId: 1 })
      .skip((currentPage - 1) * STUDENTS_PAGE_SIZE)
      .limit(STUDENTS_PAGE_SIZE)
      .populate("linkedUserId", "name email")
      .lean(),
    UserModel.find({ status: "active", studentRecordId: null }).select("name email").sort({ email: 1 }).lean(),
    StudentRecordModel.find({ status: "available" }).select("studentId fullName rosterEmail").sort({ studentId: 1 }).lean(),
  ]);
  const cohortById = new Map(cohorts.map((cohort) => [String(cohort._id), cohort]));
  const cohortRows: CohortAdminRow[] = cohorts.map((cohort) => ({
    id: String(cohort._id), cohortCode: cohort.cohortCode, nickname: cohort.nickname ?? null,
    status: cohort.status, members: 0, groupAdmins: 0,
  }));
  const availableRecords: LinkableStudentRecord[] = available.map((record) => ({
    id: String(record._id), studentId: record.studentId, fullName: record.fullName, rosterEmail: record.rosterEmail ?? null,
  }));
  const errorCode = Array.isArray(query.error) ? query.error[0] : query.error;
  const rosterTitle = selectedCohort ? `รายชื่อนักศึกษา — รุ่น ${selectedCohort.cohortCode}` : "รายชื่อนักศึกษาทุกรุ่น";
  const clearSearchHref = selectedCohort
    ? `/admin/system/students?cohort=${encodeURIComponent(selectedCohort.cohortCode)}`
    : "/admin/system/students";

  return (
    <AdminPage>
      <AdminPageHeader
        scope={{ kind: "system" }}
        title="นักศึกษาทุกรุ่น"
        description="ดูแลรายชื่อนักศึกษา นำเข้า CSV เชื่อมบัญชี และย้ายสมาชิกระหว่างรุ่น"
        actions={<><AddStudentDialog /><CsvImportDialog /></>}
      />

      {errorCode && (
        <Alert className="border-warning/40 bg-warning/[0.08]">
          <CircleAlertIcon className="text-warning-foreground" aria-hidden />
          <AlertDescription>ดำเนินการไม่สำเร็จ กรุณาตรวจสอบข้อมูลแล้วลองอีกครั้ง</AlertDescription>
        </Alert>
      )}

      {activeUnlinkedUsers.length > 0 && (
        <DataPanel
          title={<span>บัญชีที่ยังไม่เชื่อมระเบียนนักศึกษา <Badge variant="warning">{activeUnlinkedUsers.length.toLocaleString("th-TH")}</Badge></span>}
          description="เชื่อมบัญชีกับระเบียนที่ยังว่าง เพื่อกำหนดรุ่นและสิทธิ์เข้าร่วมรายการเก็บเงิน"
        >
          <div className="hidden @4xl/page:block">
            <AdminDataTable label="ตารางบัญชีที่ยังไม่เชื่อมระเบียนนักศึกษา">
              <TableHeader><TableRow><TableHead>บัญชี</TableHead><TableHead>อีเมล</TableHead><TableHead className="text-right">เชื่อมระเบียน</TableHead></TableRow></TableHeader>
              <TableBody>
                {activeUnlinkedUsers.map((user) => (
                  <TableRow key={String(user._id)}>
                    <TableCell className="font-medium">{user.name}</TableCell>
                    <TableCell className="text-body-sm text-subtle-foreground">{user.email}</TableCell>
                    <TableCell className="text-right"><LinkStudentRecordDialog userId={String(user._id)} userName={user.name} userEmail={user.email} availableRecords={availableRecords} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </AdminDataTable>
          </div>
          <RowCardList className="@4xl/page:hidden">
            {activeUnlinkedUsers.map((user) => (
              <RowCard key={String(user._id)} title={user.name} subtitle={user.email}>
                <LinkStudentRecordDialog userId={String(user._id)} userName={user.name} userEmail={user.email} availableRecords={availableRecords} />
              </RowCard>
            ))}
          </RowCardList>
        </DataPanel>
      )}

      <DataPanel
        title={rosterTitle}
        count={matchingRecordCount}
        description={searchQuery
          ? `ผลการค้นหา “${searchQuery}” · พบ ${matchingRecordCount.toLocaleString("th-TH")} จาก ${totalRecordCount.toLocaleString("th-TH")} ระเบียน`
          : "การย้ายรุ่นจะเปลี่ยนรุ่นของระเบียนและสมาชิก โดยเก็บประวัติเดิมไว้กับรุ่นที่เกิดรายการ"}
        toolbar={(
          <div className="flex flex-col gap-3">
            <form method="GET" role="search" className="grid w-full grid-cols-1 gap-3 @4xl/page:grid-cols-[minmax(14rem,0.7fr)_minmax(18rem,1fr)_auto] @4xl/page:items-end">
              <label htmlFor="cohort-filter" className="flex min-w-0 flex-col gap-2 text-body-sm font-medium">
                กรองตามรุ่น
                <select id="cohort-filter" name="cohort" defaultValue={selectedCohort?.cohortCode ?? ""} className="h-11 min-w-0 rounded-md border border-input bg-card px-3 text-base font-normal outline-none focus-visible:ring-3 focus-visible:ring-ring/25 md:text-body-sm">
                  <option value="">ทุกรุ่น</option>
                  {cohorts.map((cohort) => <option key={String(cohort._id)} value={cohort.cohortCode}>รุ่น {cohort.cohortCode}{cohort.nickname ? ` · ${cohort.nickname}` : ""}{cohort.status === "archived" ? " · เก็บถาวร" : ""}</option>)}
                </select>
              </label>
              <label htmlFor="student-search" className="flex min-w-0 flex-col gap-2 text-body-sm font-medium">
                ค้นหาชื่อ รหัสนักศึกษา หรืออีเมล
                <Input key={searchQuery} id="student-search" name="q" type="search" defaultValue={searchQuery} placeholder="พิมพ์ชื่อ รหัส หรืออีเมล" />
              </label>
              <div className="flex items-center gap-2">
                <Button type="submit" variant="outline">กรองและค้นหา</Button>
                {(selectedCohort || searchQuery) && <Link href="/admin/system/students" className={cn(buttonVariants({ variant: "ghost" }))}>ล้างตัวกรอง</Link>}
              </div>
            </form>
            {filterCode && !selectedCohort && <Badge variant="destructive" className="w-fit">ไม่พบรุ่น {filterCode}</Badge>}
            <p role="status" aria-live="polite" className="text-caption text-subtle-foreground">พบ {matchingRecordCount.toLocaleString("th-TH")} จาก {totalRecordCount.toLocaleString("th-TH")} ระเบียน</p>
          </div>
        )}
        footer={activeUnlinkedUsers.length === 0 ? <span className="inline-flex items-center gap-2 text-caption text-success-foreground"><CircleCheckIcon className="size-4" aria-hidden />ไม่มีบัญชีที่รอเชื่อม</span> : undefined}
      >
        {records.length === 0 ? (
          <div className="p-4 sm:p-6">
            <EmptyState
              icon={UsersIcon}
              title={searchQuery ? "ไม่พบรายชื่อนักศึกษาที่ตรงกับคำค้น" : "ไม่พบรายชื่อนักศึกษา"}
              description={searchQuery ? "ลองค้นหาด้วยชื่อ รหัสนักศึกษา หรืออีเมลอีกครั้ง" : selectedCohort ? "รุ่นนี้ยังไม่มีรายชื่อ หรือไม่มีข้อมูลที่ตรงกับตัวกรอง" : "เพิ่มรายชื่อหรือใช้ไฟล์ CSV เพื่อนำเข้าหลายรายการพร้อมกัน"}
              action={(searchQuery || filterCode) ? <Link href={searchQuery ? clearSearchHref : "/admin/system/students"} className={buttonVariants({ variant: "outline" })}>ล้างตัวกรอง</Link> : undefined}
            />
          </div>
        ) : (
          <>
            <div className="hidden @4xl/page:block">
              <AdminDataTable label={searchQuery ? "ตารางผลการค้นหารายชื่อนักศึกษา" : "ตารางรายชื่อนักศึกษา"} className="table-fixed">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[11%]">รหัสนักศึกษา</TableHead>
                    <TableHead className="w-[21%]">ชื่อ-นามสกุล</TableHead>
                    <TableHead className="w-[10%]">รุ่น</TableHead>
                    <TableHead className="w-[11%]">สถานะ</TableHead>
                    <TableHead className="w-[19%]">บัญชีที่เชื่อม</TableHead>
                    <TableHead className="w-[28%] text-right">จัดการ</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {records.map((student) => {
                    const id = String(student._id);
                    const linkedUser = student.linkedUserId as unknown as { name?: string; email?: string } | null;
                    const cohort = cohortById.get(String(student.groupId));
                    const status = student.status as StudentRecordStatus;
                    return (
                      <TableRow key={id}>
                        <TableCell className="whitespace-nowrap font-mono text-body-sm">{student.studentId}</TableCell>
                        <TableCell className="min-w-0 whitespace-normal">
                          <span className="block break-words font-medium">{student.fullName}</span>
                          <span className="block break-words text-caption text-subtle-foreground">{student.nickname ? `ชื่อเล่น ${student.nickname} · ` : ""}{student.rosterEmail ?? "ไม่มีอีเมลในระเบียน"}</span>
                        </TableCell>
                        <TableCell className="whitespace-normal">{cohort ? <CohortName cohort={cohort} currentAcademicYear={settings.currentAcademicYear} showMonogram={false} /> : "—"}</TableCell>
                        <TableCell><StudentRecordStatusBadge status={status} /></TableCell>
                        <TableCell className="min-w-0 whitespace-normal">{linkedUser ? <span className="block break-words text-body-sm">{linkedUser.name}<span className="block break-all text-caption text-subtle-foreground">{linkedUser.email}</span></span> : <span className="text-subtle-foreground">—</span>}</TableCell>
                        <TableCell className="w-[28%] min-w-0">
                          <div className="flex min-w-0 flex-wrap justify-end gap-2">
                            <EditStudentDialog studentRecordId={id} studentId={student.studentId} fullName={student.fullName} nickname={student.nickname ?? null} rosterEmail={student.rosterEmail ?? null} status={status} />
                            <ToggleStudentStatusDialog studentRecordId={id} fullName={student.fullName} status={status} />
                            <MoveStudentDialog studentRecordId={id} studentName={student.fullName} currentGroupId={String(student.groupId)} cohorts={cohortRows} />
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </AdminDataTable>
            </div>
            <RowCardList className="@4xl/page:hidden">
              {records.map((student) => {
                const id = String(student._id);
                const linkedUser = student.linkedUserId as unknown as { name?: string; email?: string } | null;
                const cohort = cohortById.get(String(student.groupId));
                const status = student.status as StudentRecordStatus;
                return (
                  <RowCard
                    key={id}
                    title={student.fullName}
                    status={<StudentRecordStatusBadge status={status} />}
                    subtitle={(
                      <div className="flex flex-col gap-1">
                        <span className="font-mono text-body-sm text-foreground">{student.studentId}</span>
                        {student.nickname && <span>ชื่อเล่น {student.nickname}</span>}
                        {cohort ? <CohortName cohort={cohort} currentAcademicYear={settings.currentAcademicYear} /> : "ไม่พบรุ่น"}
                        {student.rosterEmail && <span>{student.rosterEmail}</span>}
                        {linkedUser && <span>บัญชีที่เชื่อม: {linkedUser.name} · {linkedUser.email}</span>}
                      </div>
                    )}
                  >
                    <div className="grid grid-cols-2 gap-2 [&_[data-slot=button]]:w-full">
                      <EditStudentDialog studentRecordId={id} studentId={student.studentId} fullName={student.fullName} nickname={student.nickname ?? null} rosterEmail={student.rosterEmail ?? null} status={status} />
                      <ToggleStudentStatusDialog studentRecordId={id} fullName={student.fullName} status={status} />
                      <div className="col-span-2"><MoveStudentDialog studentRecordId={id} studentName={student.fullName} currentGroupId={String(student.groupId)} cohorts={cohortRows} /></div>
                    </div>
                  </RowCard>
                );
              })}
            </RowCardList>
          </>
        )}
        <AdminPagination
          basePath="/admin/system/students"
          currentPage={currentPage}
          pageSize={STUDENTS_PAGE_SIZE}
          totalItems={matchingRecordCount}
          itemLabel="ระเบียน"
          query={{ cohort: filterCode || undefined, q: searchQuery || undefined }}
        />
      </DataPanel>
    </AdminPage>
  );
}
