import { requireCohortAdminPage } from "@/lib/auth/page-session";
import Link from "next/link";
import { MailIcon } from "lucide-react";
import { NotificationStatusBadge } from "@/components/ui/status-badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, NotificationJobModel } from "@/lib/db/models";
import { formatDateTime } from "@/lib/format-date";
import { cn } from "@/lib/utils";
import type { NotificationJobStatus, NotificationJobType } from "@/lib/constants";
import { AdminPage } from "@/components/admin-ui/admin-page";
import { AdminPageHeader } from "@/components/admin-ui/page-header";
import { DataPanel } from "@/components/admin-ui/data-panel";
import { RowCard, RowCardList } from "@/components/admin-ui/responsive-rows";
import { EmptyState } from "@/components/ui/empty-state";
import { getSettings } from "@/lib/settings/get-settings";
import { formatCohortLabel } from "@/lib/cohorts/label";

const ERROR_MESSAGES: Record<string, string> = {
  "not-found": "ไม่พบรายการแจ้งเตือน",
  "not-retryable": "รายการนี้ลองส่งใหม่ไม่ได้ในสถานะปัจจุบัน",
};

const TYPE_LABELS: Record<NotificationJobType, string> = {
  collection_notice: "แจ้งรายการเก็บเงิน",
  payment_rejected: "แจ้งปฏิเสธสลิป",
  admin_slip_submitted: "แจ้งแอดมิน (สลิปใหม่)",
  credit_available: "แจ้งเครดิตคงเหลือ",
  manual_resend: "ส่งซ้ำโดยแอดมิน",
};

const STATUS_FILTERS: { value: string; label: string }[] = [
  { value: "", label: "ทั้งหมด" },
  { value: "queued", label: "รอคิว" },
  { value: "sent", label: "ส่งแล้ว" },
  { value: "failed", label: "ล้มเหลว" },
  { value: "cancelled", label: "ยกเลิก" },
];

export default async function AdminNotificationsPage({
  params,
  searchParams,
}: {
  params: Promise<{ cohort: string }>;
  searchParams: Promise<{
    status?: string;
    error?: string;
    processed?: string;
    claimed?: string;
    sent?: string;
    failed?: string;
    cancelled?: string;
    sendingDisabled?: string;
    budgetExhausted?: string;
  }>;
}) {
  const { cohort: cohortCode } = await params;
  const { cohort, groupId, user } = await requireCohortAdminPage(cohortCode);
  const pagePath = `/admin/${cohortCode}/notifications`;
  const {
    status,
    error,
    processed,
    claimed,
    sent,
    failed,
    cancelled,
    sendingDisabled,
    budgetExhausted,
  } = await searchParams;

  await dbConnect();
  const filter: Record<string, unknown> = { groupId, ...(status ? { status } : {}) };
  const [jobs, settings] = await Promise.all([
    NotificationJobModel.find(filter).sort({ createdAt: -1 }).limit(200).lean(),
    getSettings(),
  ]);

  const collectionIds = jobs.map((j) => j.collectionId).filter((id): id is NonNullable<typeof id> => !!id);
  const collections = await CollectionModel.find({ _id: { $in: collectionIds }, groupId }, { title: 1 }).lean();
  const collectionTitleById = new Map(collections.map((c) => [String(c._id), c.title]));
  const scope = {
    kind: "cohort" as const,
    cohortCode: cohort.cohortCode,
    label: formatCohortLabel(cohort, settings.currentAcademicYear),
    status: cohort.status,
  };
  const filterToolbar = (
    <nav aria-label="ตัวกรองสถานะการแจ้งเตือน" className="flex flex-wrap gap-2">
      {STATUS_FILTERS.map((filterOption) => (
        <Link
          key={filterOption.value}
          href={filterOption.value ? `${pagePath}?status=${filterOption.value}` : pagePath}
          aria-current={status === filterOption.value || (!status && filterOption.value === "") ? "page" : undefined}
          className={cn(buttonVariants({
            size: "sm",
            variant: status === filterOption.value || (!status && filterOption.value === "") ? "default" : "outline",
          }))}
        >
          {filterOption.label}
        </Link>
      ))}
    </nav>
  );

  return (
    <AdminPage>
      <AdminPageHeader
        scope={scope}
        crumbs={user.isSuperAdmin ? [{ href: "/admin", label: "ทุกรุ่น" }] : undefined}
        title="บันทึกการแจ้งเตือน"
        description={`เฉพาะรุ่น ${cohort.cohortCode} · แสดง ${jobs.length} รายการล่าสุด`}
        actions={(
          <form action={`/api/admin/${cohortCode}/notifications/process`} method="POST">
            <Button type="submit" variant="outline">ประมวลผลคิวตอนนี้</Button>
          </form>
        )}
      />

      {error && <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-4 py-3 text-body-sm text-destructive">{ERROR_MESSAGES[error] ?? "เกิดข้อผิดพลาด กรุณาลองใหม่"}</div>}
      {processed !== undefined && (
        <div role="status" className="rounded-md border border-primary/30 bg-primary/10 px-4 py-3 text-body-sm">
          ประมวลผล {claimed} รายการ — ส่งสำเร็จ {sent} รายการ, ล้มเหลว {failed} รายการ, ยกเลิก {cancelled} รายการ
          {sendingDisabled && <p className="mt-1 text-destructive">การส่งอีเมลถูกปิดใช้งานอยู่ (ตั้งค่า) จึงไม่มีรายการถูกส่งจริง เปิดใช้งาน &quot;เปิดใช้งานการส่งอีเมล&quot; ที่หน้าตั้งค่าก่อน</p>}
          {budgetExhausted && <p className="mt-1 text-warning-foreground">หมดเวลาประมวลผลรอบนี้ ยังมีงานค้าง ระบบจะทำต่อในรอบถัดไป</p>}
        </div>
      )}

      <DataPanel
        title="รายการแจ้งเตือน"
        count={jobs.length}
        description="รายการที่ล้มเหลวหลังส่งครบ 3 ครั้งสามารถลองส่งใหม่ได้"
        toolbar={filterToolbar}
        footer={`เฉพาะรุ่น ${cohort.cohortCode}`}
      >
        {jobs.length === 0 ? (
          <EmptyState icon={MailIcon} title="ไม่พบรายการแจ้งเตือน" description="ยังไม่มีรายการในสถานะนี้" />
        ) : (
          <>
            <div className="hidden @4xl/page:block">
              <Table className="table-fixed">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[16%] whitespace-normal">ผู้รับ</TableHead>
                    <TableHead className="w-[12%] whitespace-normal">ประเภท</TableHead>
                    <TableHead className="w-[15%] whitespace-normal">รายการที่เกี่ยวข้อง</TableHead>
                    <TableHead className="w-[10%] whitespace-normal">สถานะ</TableHead>
                    <TableHead className="w-[7%] whitespace-normal text-right">ครั้งที่ส่ง</TableHead>
                    <TableHead className="w-[15%] whitespace-normal">ข้อผิดพลาดล่าสุด</TableHead>
                    <TableHead className="w-[11%] whitespace-normal">วันที่สร้าง</TableHead>
                    <TableHead className="w-[14%] whitespace-normal text-right">การดำเนินการ</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {jobs.map((job) => (
                    <TableRow key={String(job._id)}>
                      <TableCell className="align-top whitespace-normal"><BreakableEmail email={job.recipientEmail} /></TableCell>
                      <TableCell className="align-top whitespace-normal break-words">{TYPE_LABELS[job.type as NotificationJobType]}</TableCell>
                      <TableCell className="align-top whitespace-normal break-words">{job.collectionId ? (collectionTitleById.get(String(job.collectionId)) ?? "—") : "—"}</TableCell>
                      <TableCell className="align-top whitespace-normal"><NotificationStatusBadge status={job.status as NotificationJobStatus} /></TableCell>
                      <TableCell className="align-top whitespace-nowrap text-right font-money">{job.attempts}/{job.maxAttempts}</TableCell>
                      <TableCell className="align-top whitespace-normal break-words text-destructive" title={job.lastError ?? undefined}>{job.lastError ?? "—"}</TableCell>
                      <TableCell className="align-top whitespace-normal">{formatDateTime(job.createdAt)}</TableCell>
                      <TableCell className="align-top whitespace-normal text-right">
                        <RetryAction job={job} cohortCode={cohortCode} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <RowCardList className="@4xl/page:hidden">
              {jobs.map((job) => (
                <RowCard
                  key={String(job._id)}
                  title={<BreakableEmail email={job.recipientEmail} />}
                  subtitle={`${TYPE_LABELS[job.type as NotificationJobType]} · ${job.collectionId ? (collectionTitleById.get(String(job.collectionId)) ?? "—") : "—"} · ${formatDateTime(job.createdAt)}`}
                  status={<NotificationStatusBadge status={job.status as NotificationJobStatus} />}
                >
                  <div className="flex flex-col gap-2 text-body-sm">
                    <span className="text-caption text-subtle-foreground">ครั้งที่ส่ง {job.attempts}/{job.maxAttempts}</span>
                    {job.lastError && <p className="break-words text-caption text-destructive">{job.lastError}</p>}
                    <RetryAction job={job} cohortCode={cohortCode} />
                  </div>
                </RowCard>
              ))}
            </RowCardList>
          </>
        )}
      </DataPanel>
    </AdminPage>
  );
}

function BreakableEmail({ email }: { email: string }) {
  const atIndex = email.lastIndexOf("@");
  if (atIndex <= 0 || atIndex === email.length - 1) {
    return <span title={email} aria-label={email} className="break-words">{email}</span>;
  }

  const local = email.slice(0, atIndex);
  const domain = email.slice(atIndex + 1);
  const segments = (value: string, keyPrefix: string) => value.split(/([._-])/).map((part, index) => (
    part === "." || part === "_" || part === "-"
      ? <span key={`${keyPrefix}-${index}`}>{part}<wbr /></span>
      : <span key={`${keyPrefix}-${index}`} data-email-fragment>{part}</span>
  ));

  return (
    <span title={email} aria-label={email} className="whitespace-normal break-normal">
      {segments(local, "local")}<wbr />@{segments(domain, "domain")}
    </span>
  );
}

function RetryAction({ job, cohortCode }: { job: { _id: unknown; status: string; leaseExpiresAt?: Date | null }; cohortCode: string }) {
  const retryable = job.status === "failed" || job.status === "cancelled" ||
    (job.status === "processing" && (!job.leaseExpiresAt || job.leaseExpiresAt <= new Date()));
  if (!retryable) return null;
  return (
    <form action={`/api/admin/${cohortCode}/notifications/${job._id}/retry`} method="POST">
      <Button type="submit" size="sm" variant="outline">ลองส่งใหม่</Button>
    </form>
  );
}
