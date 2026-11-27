import { adminAdminSystemStudentsPageMessages as messages } from "@/i18n/messages/th/admin/app";
import { formatMessage } from "@/i18n/format-message";

import Link from "next/link";
import { CircleAlertIcon, CircleCheckIcon, UsersIcon } from "lucide-react";
import { requireSuperAdminPage } from "@/lib/auth/page-session";
import { AddStudentDialog } from "@/components/admin/add-student-dialog";
import { CsvImportDialog } from "@/components/admin/csv-import-dialog";
import { RegRosterImportDialog } from "@/components/admin/reg-roster-import-dialog";
import { EditStudentDialog } from "@/components/admin/edit-student-dialog";
import { LinkStudentRecordDialog, type LinkableStudentRecord } from "@/components/admin/link-student-record-dialog";
import { ToggleStudentStatusDialog } from "@/components/admin/toggle-student-status-dialog";
import { MoveStudentDialog } from "@/components/system/move-student-dialog";
import { StudentRowActions } from "@/components/system/student-row-actions";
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
  const rosterTitle = messages.rosterTitle;
  const clearSearchHref = selectedCohort
    ? `/admin/system/students?cohort=${encodeURIComponent(selectedCohort.cohortCode)}`
    : "/admin/system/students";

  return (
    <AdminPage>
      <AdminPageHeader
        scope={{ kind: "system" }}
        title={messages.title}
        actions={<><AddStudentDialog /><RegRosterImportDialog /><CsvImportDialog /></>}
      />

      {errorCode && (
        <Alert className="border-warning/40 bg-warning/[0.08]">
          <CircleAlertIcon className="text-warning-foreground" aria-hidden />
          <AlertDescription>{messages.copy}</AlertDescription>
        </Alert>
      )}

      {activeUnlinkedUsers.length > 0 && (
        <DataPanel
          title={<span>{messages.title2}<Badge variant="warning">{activeUnlinkedUsers.length.toLocaleString("th-TH")}</Badge></span>}
          description={messages.description}
        >
          <div className="hidden @4xl/page:block">
            <AdminDataTable label={messages.label}>
              <TableHeader><TableRow><TableHead>{messages.copy2}</TableHead><TableHead>{messages.email}</TableHead><TableHead className="text-right">{messages.copy3}</TableHead></TableRow></TableHeader>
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
        count={searchQuery ? undefined : matchingRecordCount}
        description={searchQuery
          ? formatMessage(messages.description2, { searchQuery: `${searchQuery}`, matchingRecordCount: `${matchingRecordCount.toLocaleString("th-TH")}`, totalRecordCount: `${totalRecordCount.toLocaleString("th-TH")}` })
          : messages.description3}
        toolbar={(
          <div className="flex flex-col gap-3">
            <form method="GET" role="search" className="grid w-full grid-cols-1 gap-3 @4xl/page:grid-cols-[minmax(14rem,0.7fr)_minmax(18rem,1fr)_auto] @4xl/page:items-end">
              <label htmlFor="cohort-filter" className="flex min-w-0 flex-col gap-2 text-body-sm font-medium">{messages.toolbar}<select id="cohort-filter" name="cohort" defaultValue={selectedCohort?.cohortCode ?? ""} className="h-11 min-w-0 rounded-md border border-input bg-card px-3 text-base font-normal outline-none focus-visible:ring-3 focus-visible:ring-ring md:text-body-sm">
                  <option value="">{messages.toolbar2}</option>
                  {cohorts.map((cohort) => <option key={String(cohort._id)} value={cohort.cohortCode}>{messages.cohort}{cohort.cohortCode}{cohort.nickname ? ` · ${cohort.nickname}` : ""}{cohort.status === "archived" ? messages.text : ""}</option>)}
                </select>
              </label>
              <label htmlFor="student-search" className="flex min-w-0 flex-col gap-2 text-body-sm font-medium">{messages.toolbar3}<Input key={searchQuery} id="student-search" name="q" type="search" defaultValue={searchQuery} placeholder={messages.placeholder} />
              </label>
              <div className="flex items-center gap-2">
                <Button type="submit" variant="outline">{messages.toolbar4}</Button>
                {(selectedCohort || searchQuery) && <Link href="/admin/system/students" className={cn(buttonVariants({ variant: "ghost" }))}>{messages.copy4}</Link>}
              </div>
            </form>
            {filterCode && !selectedCohort && <Badge variant="destructive" className="w-fit">{messages.toolbar5}{filterCode}</Badge>}
            <p role="status" aria-live="polite" className="sr-only">{messages.toolbar6}{matchingRecordCount.toLocaleString("th-TH")}{messages.toolbar7}{totalRecordCount.toLocaleString("th-TH")}{messages.toolbar8}</p>
          </div>
        )}
        footer={activeUnlinkedUsers.length === 0 ? <span className="inline-flex items-center gap-2 text-caption text-success-foreground"><CircleCheckIcon className="size-4" aria-hidden />{messages.footer}</span> : undefined}
      >
        {records.length === 0 ? (
          <div className="p-4 sm:p-6">
            <EmptyState
              icon={UsersIcon}
              title={searchQuery ? messages.notFoundTitle : messages.notFoundTitle2}
              description={searchQuery ? messages.description4 : selectedCohort ? undefined : messages.addDescription}
              action={(searchQuery || filterCode) ? <Link href={searchQuery ? clearSearchHref : "/admin/system/students"} className={buttonVariants({ variant: "outline" })}>{messages.copy4}</Link> : undefined}
            />
          </div>
        ) : (
          <>
            <div className="hidden @4xl/page:block">
              <AdminDataTable label={searchQuery ? messages.label2 : messages.label3} className="table-fixed">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[11%]">{messages.studentId}</TableHead>
                    <TableHead className="w-[21%]">{messages.fullName}</TableHead>
                    <TableHead className="w-[10%]">{messages.cohort2}</TableHead>
                    <TableHead className="w-[11%]">{messages.status}</TableHead>
                    <TableHead className="w-[19%]">{messages.copy5}</TableHead>
                    <TableHead className="w-[28%] text-right">{messages.copy6}</TableHead>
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
                          <span className="block break-words text-caption text-subtle-foreground">{student.nickname ? formatMessage(messages.text2, { nickname: `${student.nickname}` }) : ""}{student.rosterEmail ?? messages.empty}</span>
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
                        {student.nickname && <span>{messages.nickname}{student.nickname}</span>}
                        {cohort ? <CohortName cohort={cohort} currentAcademicYear={settings.currentAcademicYear} /> : messages.subtitle}
                        {student.rosterEmail && <span>{student.rosterEmail}</span>}
                        {linkedUser && <span>{messages.subtitle2}{linkedUser.name} · {linkedUser.email}</span>}
                      </div>
                    )}
                  >
                    <StudentRowActions
                      studentRecordId={id}
                      studentId={student.studentId}
                      fullName={student.fullName}
                      nickname={student.nickname ?? null}
                      rosterEmail={student.rosterEmail ?? null}
                      status={status}
                      currentGroupId={String(student.groupId)}
                      cohorts={cohortRows}
                    />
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
          itemLabel={messages.itemLabel}
          query={{ cohort: filterCode || undefined, q: searchQuery || undefined }}
        />
      </DataPanel>
    </AdminPage>
  );
}
