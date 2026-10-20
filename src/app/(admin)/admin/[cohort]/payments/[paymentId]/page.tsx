import { requireCohortAdminPage } from "@/lib/auth/page-session";
import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import mongoose from "mongoose";
import Link from "next/link";
import { ExternalLinkIcon, InfoIcon, TriangleAlertIcon } from "lucide-react";
import { CollectionStatusBadge, PaymentStatusBadge } from "@/components/ui/status-badge";
import { MoneyAmount } from "@/components/ui/money-amount";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { EmptyState } from "@/components/ui/empty-state";
import { PaymentReviewActions } from "@/components/admin/payment-review-actions";
import { ManualResendButton } from "@/components/admin/manual-resend-button";
import { AdminPage } from "@/components/admin-ui/admin-page";
import { AdminPageHeader } from "@/components/admin-ui/page-header";
import { DataPanel } from "@/components/admin-ui/data-panel";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel, SlipSubmissionModel, UserModel } from "@/lib/db/models";
import { getDisplayPaymentStatus } from "@/lib/billing/overdue";
import { getSettings } from "@/lib/settings/get-settings";
import { formatCohortLabel } from "@/lib/cohorts/label";
import { formatDateTime } from "@/lib/format-date";
import { cn } from "@/lib/utils";
import type { PaymentStatus } from "@/lib/constants";

export default async function AdminPaymentDetailPage({ params }: { params: Promise<{ cohort: string; paymentId: string }> }) {
  const { cohort: cohortCode, paymentId } = await params;
  const { cohort: adminCohort, groupId, user } = await requireCohortAdminPage(cohortCode);
  if (!mongoose.isValidObjectId(paymentId)) notFound();

  await dbConnect();
  const payment = await PaymentModel.findOne({ _id: paymentId, groupId }).lean();
  if (!payment) notFound();

  const collection = await CollectionModel.findOne({ _id: payment.collectionId, groupId }).lean();
  if (!collection) notFound();

  const member = collection.memberSnapshot.find(
    (m) => String(m.studentRecordId) === String(payment.studentRecordId)
  );

  const [slipHistory, reviewer, settings] = await Promise.all([
    SlipSubmissionModel.find({ paymentId: payment._id, groupId }).sort({ createdAt: -1 }).lean(),
    payment.reviewedBy
      ? UserModel.findOne({
          _id: payment.reviewedBy,
          $or: [{ groupId }, { isSuperAdmin: true }],
        }, { name: 1 }).lean()
      : null,
    getSettings(),
  ]);
  const activeSlip = slipHistory.find((s) => String(s._id) === String(payment.activeSlipSubmissionId)) ?? null;
  const amountDifferenceSatang = activeSlip
    ? activeSlip.submittedPaidAmountSatang - payment.netAmountDueSatang
    : 0;
  const status = getDisplayPaymentStatus(payment.status as PaymentStatus, collection.dueDate);
  const hasDuplicate = Boolean(payment.duplicateWarning?.imageHash || payment.duplicateWarning?.referenceId);
  const scope = {
    kind: "cohort" as const,
    cohortCode: adminCohort.cohortCode,
    label: formatCohortLabel(adminCohort, settings.currentAcademicYear),
    status: adminCohort.status,
  };

  return (
    <AdminPage>
      <AdminPageHeader
        scope={scope}
        crumbs={user.isSuperAdmin ? [{ href: "/admin", label: "ทุกรุ่น" }] : undefined}
        title={collection.title}
        description={(member?.name ?? "-") + " · " + (member?.studentId ?? "-")}
        meta={<PaymentStatusBadge status={payment.status as PaymentStatus} dueDate={collection.dueDate} collectionStatus={collection.status} />}
        actions={collection.status !== "cancelled" ? (
          <ManualResendButton paymentId={String(payment._id)} cohortCode={cohortCode} />
        ) : undefined}
      />

      <div className="grid min-w-0 gap-6 @4xl/page:items-start @4xl/page:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <div className="contents @4xl/page:sticky @4xl/page:top-4 @4xl/page:col-start-2 @4xl/page:row-start-1 @4xl/page:flex @4xl/page:self-start @4xl/page:flex-col @4xl/page:gap-6">
          <DataPanel
            title="ตรวจสอบยอด"
            elevated
            className="order-1 @4xl/page:order-none"
          >
            <div className="flex flex-col gap-4 p-4 sm:p-6">
              {collection.status === "cancelled" && (
                <Alert role="status" className="border-destructive/30 bg-destructive/[0.06]">
                  <AlertDescription className="flex flex-col gap-2 text-destructive-hover">
                    <CollectionStatusBadge status="cancelled" />
                    <span>รายการนี้ถูกยกเลิกและถูกแช่แข็ง จึงไม่สามารถอนุมัติ ปฏิเสธ หรือส่งแจ้งเตือนซ้ำได้</span>
                  </AlertDescription>
                </Alert>
              )}

              {hasDuplicate && (
                <Alert variant="destructive">
                  <AlertDescription className="flex items-start gap-2">
                    <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
                    <span>
                      สงสัยว่าเป็นสลิปซ้ำ:
                      {payment.duplicateWarning?.imageHash ? " รูปภาพตรงกับสลิปอื่น" : ""}
                      {payment.duplicateWarning?.referenceId ? " เลขที่รายการตรงกับสลิปอื่น" : ""}
                    </span>
                  </AlertDescription>
                </Alert>
              )}

              <dl className="divide-y divide-border">
                <MoneyLadderRow label="ยอดตั้งต้น" satang={payment.originalAmountSatang} />
                <MoneyLadderRow label="ยอดที่ต้องจ่าย" satang={payment.netAmountDueSatang} />
                <MoneyLadderRow
                  label="ยอดที่แจ้งโอน"
                  value={activeSlip ? <MoneyAmount satang={activeSlip.submittedPaidAmountSatang} /> : "—"}
                />
                {activeSlip && amountDifferenceSatang !== 0 && (
                  <MoneyLadderRow
                    label={amountDifferenceSatang < 0 ? "ยอดที่แจ้งขาด" : "ยอดที่แจ้งเกิน"}
                    value={<MoneyAmount satang={Math.abs(amountDifferenceSatang)} />}
                    tone="warning"
                  />
                )}
                <MoneyLadderRow
                  label="ยอดที่อนุมัติจริง"
                  value={payment.paidAmountSatang > 0 ? <MoneyAmount satang={payment.paidAmountSatang} /> : "—"}
                />
              </dl>
            </div>
          </DataPanel>

          <DataPanel
            title="การตัดสินใจ"
            className="order-3 @4xl/page:order-none"
          >
            <div className="flex flex-col gap-4 p-4 sm:p-6">
              {collection.status !== "cancelled" && status === "pending_review" && activeSlip && (
                <PaymentReviewActions
                  key={String(activeSlip._id)}
                  slipSubmissionId={String(activeSlip._id)}
                  paymentId={String(payment._id)}
                  cohortCode={cohortCode}
                  netAmountDueSatang={payment.netAmountDueSatang}
                  suggestedPaidAmountSatang={activeSlip.submittedPaidAmountSatang}
                />
              )}
              {status === "rejected" && payment.rejectionReason && (
                <Alert variant="destructive">
                  <AlertDescription>เหตุผลที่ปฏิเสธ: {payment.rejectionReason}</AlertDescription>
                </Alert>
              )}
              {(status === "paid" || status === "rejected") && (
                <p className="text-body-sm text-subtle-foreground">
                  ตรวจสอบโดย {reviewer?.name ?? "-"} เมื่อ {payment.reviewedAt ? formatDateTime(payment.reviewedAt) : "-"}
                  {payment.adminReviewNote ? " · หมายเหตุ: " + payment.adminReviewNote : ""}
                </p>
              )}
              {collection.status !== "cancelled" && status !== "pending_review" && status !== "paid" && status !== "rejected" && (
                <p className="text-body-sm text-subtle-foreground">ยังไม่มีการตัดสินใจที่ต้องดำเนินการสำหรับรายการนี้</p>
              )}
              {collection.status === "cancelled" && (
                <p className="text-body-sm text-subtle-foreground">ไม่มีการดำเนินการที่ต้องทำสำหรับรายการที่ถูกยกเลิก</p>
              )}
            </div>
          </DataPanel>
        </div>

        <DataPanel
          title="สลิปล่าสุด"
          description={activeSlip ? "ส่งเมื่อ " + formatDateTime(activeSlip.createdAt) : undefined}
          className="order-2 @4xl/page:order-none @4xl/page:col-start-1 @4xl/page:row-start-1"
        >
          <div className="flex flex-col gap-3 p-4 sm:p-6">
            {activeSlip ? (
              <>
                <a
                  href={"/api/slips/" + activeSlip._id + "/file"}
                  target="_blank"
                  rel="noreferrer"
                  className="group flex min-h-44 items-center justify-center overflow-hidden rounded-md bg-muted/40 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/25"
                  aria-label="เปิดไฟล์สลิปขนาดเต็มในแท็บใหม่"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={"/api/slips/" + activeSlip._id + "/file"}
                    alt="สลิปโอนเงิน"
                    className="max-h-[70vh] w-full rounded-md object-contain"
                  />
                </a>
                <a
                  href={"/api/slips/" + activeSlip._id + "/file"}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-11 items-center gap-2 self-start rounded-md px-2 text-body-sm text-accent underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/25"
                >
                  <ExternalLinkIcon className="size-4" aria-hidden />
                  เปิดไฟล์ขนาดเต็ม
                </a>
              </>
            ) : (
              <EmptyState title="ยังไม่มีสลิป" description="สมาชิกยังไม่ได้ส่งสลิปสำหรับรายการนี้" />
            )}
          </div>
        </DataPanel>

        <DataPanel
          title="ข้อมูลช่วยตรวจ (OCR)"
          description={(
            <span className="inline-flex items-start gap-1.5">
              <InfoIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              ใช้ประกอบการตรวจเท่านั้น ระบบไม่ใช้ยอดนี้คำนวณ
            </span>
          )}
          className="order-4 @4xl/page:order-none @4xl/page:col-start-1 @4xl/page:row-start-2"
        >
          {activeSlip ? (
            <dl className="grid grid-cols-[8rem_minmax(0,1fr)] gap-x-4 gap-y-3 p-4 sm:p-6">
              <dt className="text-caption text-subtle-foreground">ข้อความที่อ่านได้</dt>
              <dd className="break-words whitespace-pre-wrap text-body-sm">{activeSlip.ocrRawText ? activeSlip.ocrRawText.slice(0, 300) : "ไม่มีข้อมูล OCR"}</dd>
              <dt className="text-caption text-subtle-foreground">ยอดเงินที่ OCR อ่านได้</dt>
              <dd className="text-body-sm">{activeSlip.ocrExtractedAmountSatang != null ? <MoneyAmount satang={activeSlip.ocrExtractedAmountSatang} /> : "—"}</dd>
              <dt className="text-caption text-subtle-foreground">วันเวลาที่ OCR อ่านได้</dt>
              <dd className="text-body-sm">{activeSlip.ocrExtractedDateTime ? formatDateTime(activeSlip.ocrExtractedDateTime) : "—"}</dd>
              <dt className="text-caption text-subtle-foreground">เลขที่รายการ</dt>
              <dd className="break-words text-body-sm">{activeSlip.ocrExtractedReferenceId ?? "—"}</dd>
              <dt className="text-caption text-subtle-foreground">ผู้รับโอน</dt>
              <dd className="break-words text-body-sm">{activeSlip.ocrExtractedReceiverText ?? "—"}</dd>
              <dt className="text-caption text-subtle-foreground">หมายเหตุสมาชิก</dt>
              <dd className="break-words text-body-sm">{activeSlip.memberNote || "—"}</dd>
            </dl>
          ) : (
            <div className="p-4 sm:p-6"><EmptyState title="ไม่มีข้อมูลให้ตรวจ" description="ข้อมูล OCR จะแสดงเมื่อสมาชิกส่งสลิป" /></div>
          )}
        </DataPanel>

        {slipHistory.length > 0 && (
          <DataPanel
            title="ประวัติการส่งสลิป"
            count={slipHistory.length}
            className="order-5 @4xl/page:order-none @4xl/page:col-start-1 @4xl/page:row-start-3"
          >
            <ul className="divide-y divide-border">
              {slipHistory.map((slip) => (
                <li key={String(slip._id)}>
                  <Link
                    href={"/api/slips/" + slip._id + "/file"}
                    target="_blank"
                    rel="noreferrer"
                    className="flex min-h-14 items-center justify-between gap-3 px-4 py-3 text-body-sm hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/25 sm:px-6"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="text-caption text-subtle-foreground">{formatDateTime(slip.createdAt)}</span>
                      <ExternalLinkIcon className="size-3.5 shrink-0 text-subtle-foreground" aria-hidden />
                    </span>
                    <span className="shrink-0"><MoneyAmount satang={slip.submittedPaidAmountSatang} /></span>
                  </Link>
                </li>
              ))}
            </ul>
          </DataPanel>
        )}
      </div>
    </AdminPage>
  );
}

function MoneyLadderRow({
  label,
  satang,
  value,
  tone = "neutral",
}: {
  label: string;
  satang?: number;
  value?: ReactNode;
  tone?: "neutral" | "warning";
}) {
  return (
    <div className="flex min-h-14 items-center justify-between gap-4 py-3">
      <dt className="text-caption text-subtle-foreground">{label}</dt>
      <dd className={cn("shrink-0 text-right font-money text-h4", tone === "warning" ? "text-warning-foreground" : "text-foreground")}>
        {value ?? (satang != null ? <MoneyAmount satang={satang} /> : "—")}
      </dd>
    </div>
  );
}
