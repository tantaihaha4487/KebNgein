import { requireCohortAdminPage } from "@/lib/auth/page-session";
import Link from "next/link";
import { NotificationStatusBadge } from "@/components/ui/status-badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, NotificationJobModel } from "@/lib/db/models";
import { formatDateTime } from "@/lib/format-date";
import { cn } from "@/lib/utils";
import type { NotificationJobStatus, NotificationJobType } from "@/lib/constants";
import { ArchivedCohortBanner } from "@/components/cohort/archived-cohort-banner";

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
  const { cohort, groupId } = await requireCohortAdminPage(cohortCode);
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
  const jobs = await NotificationJobModel.find(filter).sort({ createdAt: -1 }).limit(200).lean();

  const collectionIds = jobs.map((j) => j.collectionId).filter((id): id is NonNullable<typeof id> => !!id);
  const collections = await CollectionModel.find({ _id: { $in: collectionIds }, groupId }, { title: 1 }).lean();
  const collectionTitleById = new Map(collections.map((c) => [String(c._id), c.title]));

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8">
      <ArchivedCohortBanner status={cohort.status} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-heading text-h2 text-foreground">บันทึกการแจ้งเตือน</h1>
        <form action={`/api/admin/${cohortCode}/notifications/process`} method="POST">
          <Button type="submit" variant="outline">
            ประมวลผลคิวตอนนี้
          </Button>
        </form>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {ERROR_MESSAGES[error] ?? "เกิดข้อผิดพลาด กรุณาลองใหม่"}
        </div>
      )}
      {processed !== undefined && (
        <div className="rounded-lg border border-primary/30 bg-primary/10 px-4 py-3 text-sm">
          ประมวลผล {claimed} รายการ — ส่งสำเร็จ {sent} รายการ, ล้มเหลว {failed} รายการ, ยกเลิก {cancelled} รายการ
          {sendingDisabled && (
            <p className="mt-1 text-destructive">
              การส่งอีเมลถูกปิดใช้งานอยู่ (ตั้งค่า) จึงไม่มีรายการถูกส่งจริง เปิดใช้งาน &quot;เปิดใช้งานการส่งอีเมล&quot; ที่หน้าตั้งค่าก่อน
            </p>
          )}
          {budgetExhausted && (
            <p className="mt-1 text-warning-foreground">
              หมดเวลาประมวลผลรอบนี้ ยังมีงานค้าง ระบบจะทำต่อในรอบถัดไป
            </p>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {STATUS_FILTERS.map((f) => (
          <Link
            key={f.value}
            href={f.value ? `${pagePath}?status=${f.value}` : pagePath}
            className={cn(
              buttonVariants({
                size: "sm",
                variant: status === f.value || (!status && f.value === "") ? "default" : "outline",
              })
            )}
          >
            {f.label}
          </Link>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>รายการแจ้งเตือน ({jobs.length})</CardTitle>
          <CardDescription>รายการที่ล้มเหลวหลังส่งครบ 3 ครั้งสามารถลองส่งใหม่ได้</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>ผู้รับ</TableHead>
                <TableHead>ประเภท</TableHead>
                <TableHead>รายการที่เกี่ยวข้อง</TableHead>
                <TableHead>สถานะ</TableHead>
                <TableHead>ครั้งที่ส่ง</TableHead>
                <TableHead>ข้อผิดพลาดล่าสุด</TableHead>
                <TableHead>วันที่สร้าง</TableHead>
                <TableHead className="text-right">การดำเนินการ</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {jobs.map((job) => (
                <TableRow key={String(job._id)}>
                  <TableCell>{job.recipientEmail}</TableCell>
                  <TableCell>{TYPE_LABELS[job.type as NotificationJobType]}</TableCell>
                  <TableCell>
                    {job.collectionId ? (collectionTitleById.get(String(job.collectionId)) ?? "-") : "-"}
                  </TableCell>
                  <TableCell>
                    <NotificationStatusBadge status={job.status as NotificationJobStatus} />
                  </TableCell>
                  <TableCell>
                    {job.attempts}/{job.maxAttempts}
                  </TableCell>
                  <TableCell className="max-w-64 truncate text-destructive" title={job.lastError ?? undefined}>
                    {job.lastError ?? "-"}
                  </TableCell>
                  <TableCell>{formatDateTime(job.createdAt)}</TableCell>
                  <TableCell className="text-right">
                    {(job.status === "failed" ||
                      job.status === "cancelled" ||
                      (job.status === "processing" &&
                        (!job.leaseExpiresAt ||
                          job.leaseExpiresAt <= new Date()))) && (
                      <form action={`/api/admin/${cohortCode}/notifications/${job._id}/retry`} method="POST">
                        <Button type="submit" size="sm" variant="outline">
                          ลองส่งใหม่
                        </Button>
                      </form>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </main>
  );
}
