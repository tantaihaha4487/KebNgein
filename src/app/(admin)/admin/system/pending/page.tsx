import Link from "next/link";
import { TriangleAlertIcon, UserCheckIcon } from "lucide-react";
import { requireSuperAdminPage } from "@/lib/auth/page-session";
import { ApproveUserDialog } from "@/components/admin/approve-user-dialog";
import { RejectUserDialog } from "@/components/admin/reject-user-dialog";
import { AdminPage } from "@/components/admin-ui/admin-page";
import { AdminPageHeader } from "@/components/admin-ui/page-header";
import { DataPanel } from "@/components/admin-ui/data-panel";
import { RowCard, RowCardList } from "@/components/admin-ui/responsive-rows";
import { CohortBadge } from "@/components/cohort/cohort-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { UserStatusBadge } from "@/components/ui/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { dbConnect } from "@/lib/db/connect";
import { CohortGroupModel, UserModel } from "@/lib/db/models";
import { getSettings } from "@/lib/settings/get-settings";
import { deriveCohortCode } from "@/lib/cohorts";
import { formatDateTime } from "@/lib/format-date";

export default async function SystemPendingPage() {
  await requireSuperAdminPage();
  await dbConnect();
  const [users, cohorts, settings] = await Promise.all([
    UserModel.find({ status: "pending" }).sort({ createdAt: 1 }).lean(),
    CohortGroupModel.find({}).sort({ cohortCode: 1 }).lean(),
    getSettings(),
  ]);
  const cohortByCode = new Map(cohorts.map((cohort) => [cohort.cohortCode, cohort]));

  return (
    <AdminPage>
      <AdminPageHeader
        scope={{ kind: "system" }}
        title="คิวผู้ใช้รอตรวจสอบ"
        description={`${users.length.toLocaleString("th-TH")} คำขอ · เรียงจากส่งก่อน`}
      />
      <DataPanel
        title="รายการรออนุมัติ"
        count={users.length}
        description="ตรวจสอบรหัสนักศึกษาและรุ่นที่ผู้ใช้ส่งมาก่อนอนุมัติการเข้าใช้งาน"
        elevated
      >
        {users.length === 0 ? (
          <div className="p-4 sm:p-6">
            <EmptyState icon={UserCheckIcon} title="ไม่มีผู้ใช้รอตรวจสอบ" description="เมื่อมีผู้ใช้ส่งรหัสนักศึกษา รายการจะแสดงที่นี่" className="[&>span:first-child]:bg-success/[0.12] [&>span:first-child]:text-success-foreground" />
          </div>
        ) : (
          <>
            <div className="hidden @4xl/page:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>ผู้ใช้</TableHead>
                    <TableHead>รหัสที่ส่งมา</TableHead>
                    <TableHead>รุ่นที่คาดหมาย</TableHead>
                    <TableHead>ส่งเมื่อ</TableHead>
                    <TableHead>สถานะ</TableHead>
                    <TableHead className="text-right">ดำเนินการ</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {users.map((user) => {
                    const submitted = user.submittedStudentId ?? "";
                    const code = user.submittedCohortCode ?? (submitted ? deriveCohortCode(submitted) : "");
                    const cohort = cohortByCode.get(code);
                    return (
                      <TableRow key={String(user._id)}>
                        <TableCell>
                          <div className="flex min-w-48 items-center gap-3">
                            <Avatar size="sm"><AvatarFallback>{user.name.slice(0, 1)}</AvatarFallback></Avatar>
                            <div className="min-w-0">
                              <span className="block truncate font-medium">{user.name}</span>
                              <span className="block truncate text-caption text-subtle-foreground">{user.email}</span>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="font-mono text-body-sm">{submitted || "ยังไม่ได้ส่ง"}</TableCell>
                        <TableCell>{cohort ? <CohortBadge cohort={cohort} currentAcademicYear={settings.currentAcademicYear} /> : <MissingCohort code={code} />}</TableCell>
                        <TableCell className="whitespace-nowrap text-body-sm text-subtle-foreground">{formatDateTime(user.createdAt)}</TableCell>
                        <TableCell><UserStatusBadge status="pending" /></TableCell>
                        <TableCell className="w-48">
                          <div className="flex flex-col items-end gap-2">
                            <ApproveUserDialog userId={String(user._id)} userName={user.name} defaultStudentId={submitted} triggerClassName="w-full" />
                            <div className="w-full border-t border-border pt-2">
                              <RejectUserDialog userId={String(user._id)} userName={user.name} triggerClassName="w-full" />
                            </div>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
            <RowCardList className="@4xl/page:hidden">
              {users.map((user) => {
                const submitted = user.submittedStudentId ?? "";
                const code = user.submittedCohortCode ?? (submitted ? deriveCohortCode(submitted) : "");
                const cohort = cohortByCode.get(code);
                return (
                  <RowCard
                    key={String(user._id)}
                    title={user.name}
                    subtitle={(
                      <div className="flex flex-col gap-1.5">
                        <span>{user.email}</span>
                        <span className="font-mono text-body-sm text-foreground">{submitted || "ยังไม่ได้ส่ง"}</span>
                        <span className="inline-flex flex-wrap items-center gap-2">{cohort ? <CohortBadge cohort={cohort} currentAcademicYear={settings.currentAcademicYear} /> : <MissingCohort code={code} />}</span>
                        <span>ส่งเมื่อ {formatDateTime(user.createdAt)}</span>
                      </div>
                    )}
                    status={<UserStatusBadge status="pending" />}
                  >
                    <div className="flex flex-col gap-2">
                      <ApproveUserDialog userId={String(user._id)} userName={user.name} defaultStudentId={submitted} triggerClassName="w-full" />
                      <div className="border-t border-border pt-2">
                        <RejectUserDialog userId={String(user._id)} userName={user.name} triggerClassName="w-full" />
                      </div>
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

function MissingCohort({ code }: { code: string }) {
  if (!code) return <span className="text-subtle-foreground">—</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      <Badge variant="warning"><TriangleAlertIcon aria-hidden />ยังไม่มีรุ่น {code}</Badge>
      <Link href="/admin/system/cohorts" className="min-h-11 content-center text-body-sm font-medium text-accent underline underline-offset-2">สร้างรุ่น</Link>
    </span>
  );
}
