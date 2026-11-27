import { adminAdminCohortStudentsPageMessages as messages } from "@/i18n/messages/th/admin/app";
import { formatMessage } from "@/i18n/format-message";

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
        crumbs={admin.isSuperAdmin ? [{ href: "/admin", label: messages.label }] : undefined}
        title={messages.title}
        actions={admin.isSuperAdmin ? (
          <Link href={manageHref} className={cn(buttonVariants({ variant: "outline" }))}>{messages.actions}</Link>
        ) : undefined}
      />

      <form
        method="GET"
        action={`/admin/${cohort.cohortCode}/students`}
        role="search"
        className="sticky top-[calc(var(--admin-topbar-h)+0.5rem)] z-30 -mx-4 flex items-center gap-2 border-y border-border bg-background/95 px-4 py-2 backdrop-blur-sm sm:-mx-6 sm:px-6"
      >
        <label htmlFor="cohort-student-search" className="sr-only">{messages.search}</label>
        <Input
          key={searchQuery}
          id="cohort-student-search"
          name="q"
          type="search"
          defaultValue={searchQuery}
          placeholder={messages.searchPlaceholder}
          className="flex-1"
        />
        <Button type="submit" size="icon" variant="outline" aria-label={messages.search2}>
          <SearchIcon aria-hidden />
        </Button>
        {searchQuery && (
          <Link
            href={`/admin/${cohort.cohortCode}/students`}
            className={buttonVariants({ variant: "outline", size: "icon" })}
            aria-label={messages.ariaLabel}
          >
            <XIcon aria-hidden />
          </Link>
        )}
        <p role="status" aria-live="polite" className="sr-only">{messages.copy}{students.length.toLocaleString("th-TH")}{messages.copy2}{totalStudentCount.toLocaleString("th-TH")}{messages.copy3}</p>
      </form>

      <DataPanel
        title={messages.title2}
        count={searchQuery ? undefined : students.length}
        description={searchQuery
          ? formatMessage(messages.description, { searchQuery: `${searchQuery}`, length: `${students.length.toLocaleString("th-TH")}`, totalStudentCount: `${totalStudentCount.toLocaleString("th-TH")}` })
          : messages.description2}
        footer={messages.footer}
      >
        {students.length === 0 ? (
          <EmptyState
            icon={UsersIcon}
            title={searchQuery ? messages.notFoundTitle : messages.title3}
            description={searchQuery ? messages.description3 : undefined}
            action={searchQuery ? <Link href={`/admin/${cohort.cohortCode}/students`} className={buttonVariants({ variant: "outline" })}>{messages.ariaLabel}</Link> : undefined}
          />
        ) : (
          <>
            <div className="hidden @4xl/page:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{messages.studentId}</TableHead>
                    <TableHead>{messages.fullName}</TableHead>
                    <TableHead>{messages.status}</TableHead>
                    <TableHead>{messages.copy4}</TableHead>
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
                        <span className="font-mono text-body-sm text-foreground">{messages.studentId2}{student.studentId}</span>
                        {student.nickname && <span>{messages.nickname}{student.nickname}</span>}
                        {student.rosterEmail && <span>{student.rosterEmail}</span>}
                      </div>
                    )}
                    status={<StudentRecordStatusBadge status={student.status as StudentRecordStatus} />}
                  >
                    <div className="flex flex-col gap-1 text-body-sm">
                      <span className="text-caption text-subtle-foreground">{messages.copy4}</span>
                      {linkedUser ? <><span>{linkedUser.name}</span><span className="text-caption text-subtle-foreground">{linkedUser.email}</span></> : <span className="text-subtle-foreground">{messages.copy5}</span>}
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
