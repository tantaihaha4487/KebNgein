import type { Metadata } from "next";
import { requireCohortAdminPage } from "@/lib/auth/page-session";
import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import mongoose from "mongoose";
import Link from "next/link";
import { ExternalLinkIcon, InfoIcon, TriangleAlertIcon } from "lucide-react";
import { PaymentStatusBadge } from "@/components/ui/status-badge";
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

export const metadata: Metadata = {
  title: "ตรวจสอบการชำระเงิน",
};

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
        description={`สมาชิก: ${member?.name ?? "-"} · ${member?.studentId ?? "-"}`}
        meta={<PaymentStatusBadge status={payment.status as PaymentStatus} dueDate={collection.dueDate} collectionStatus={collection.status} />}
      />

      <div className="grid min-w-0 gap-6 @4xl/page:grid-cols-[minmax(0,1.1fr)_minmax(22rem,0.9fr)] @4xl/page:items-start">
        <DataPanel
          title="สลิปที่ส่ง"
          description={activeSlip ? "ส่งเมื่อ " + formatDateTime(activeSlip.createdAt) : undefined}
          className="min-w-0"
        >
          <div className="flex min-w-0 flex-col gap-3 px-4 pb-4 sm:px-6 sm:pb-6">
            {activeSlip ? (
              <>
                <a
                  href={"/api/slips/" + activeSlip._id + "/file"}
                  target="_blank"
                  rel="noreferrer"
                  className="group flex min-h-44 min-w-0 items-center justify-center overflow-hidden rounded-md bg-muted/40 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring"
                  aria-label="เปิดไฟล์สลิปขนาดเต็มในแท็บใหม่"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={"/api/slips/" + activeSlip._id + "/file"}
                    alt="สลิปโอนเงิน"
                    className="max-h-[65dvh] w-full rounded-md object-contain"
                  />
                </a>
                <a
                  href={"/api/slips/" + activeSlip._id + "/file"}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-11 items-center gap-2 self-start rounded-md px-2 text-body-sm text-accent underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring"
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
          title="ตรวจสอบยอดและตัดสินใจ"
          elevated
          className="min-w-0"
        >
          <div className="flex min-w-0 flex-col gap-3 px-4 pb-4 sm:px-6 sm:pb-6">
            {collection.status === "cancelled" && (
              <Alert role="status" className="border-destructive/30 bg-destructive/[0.06]">
                <AlertDescription className="text-destructive-hover">
                  ยกเลิกแล้ว รายการนี้อนุมัติ ปฏิเสธ หรือส่งแจ้งเตือนซ้ำไม่ได้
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

            <dl aria-label="ยอดตรวจสอบ" className="divide-y divide-border">
              <MoneyLadderRow label="ยอดที่ต้องจ่าย" satang={payment.netAmountDueSatang} emphasis />
              {payment.originalAmountSatang !== payment.netAmountDueSatang && (
                <MoneyLadderRow label="ยอดตั้งต้น" satang={payment.originalAmountSatang} />
              )}
              <MoneyLadderRow
                label="ยอดที่สมาชิกแจ้งโอน"
                value={activeSlip ? <MoneyAmount satang={activeSlip.submittedPaidAmountSatang} /> : "—"}
              />
              <MoneyLadderRow
                label={<span>ยอดที่ OCR อ่านได้ <span className="text-caption font-normal text-subtle-foreground">ข้อมูลช่วยตรวจ</span></span>}
                value={activeSlip?.ocrExtractedAmountSatang != null ? <MoneyAmount satang={activeSlip.ocrExtractedAmountSatang} /> : "—"}
              />
              {status === "paid" && (
                <MoneyLadderRow
                  label="ยอดที่อนุมัติจริง"
                  value={payment.paidAmountSatang > 0 ? <MoneyAmount satang={payment.paidAmountSatang} /> : "—"}
                  emphasis
                />
              )}
              {status !== "pending_review" && activeSlip && amountDifferenceSatang !== 0 && (
                <MoneyLadderRow
                  label={amountDifferenceSatang < 0 ? "ยอดที่สมาชิกแจ้งขาด" : "ยอดที่สมาชิกแจ้งเกิน"}
                  value={<MoneyAmount satang={Math.abs(amountDifferenceSatang)} />}
                  tone="warning"
                />
              )}
            </dl>

            {activeSlip ? (
              <section aria-labelledby="slip-facts-heading" className="min-w-0 border-t border-border pt-3">
                <div className="flex items-start gap-2">
                  <InfoIcon className="mt-0.5 size-4 shrink-0 text-subtle-foreground" aria-hidden />
                  <div className="min-w-0">
                    <h3 id="slip-facts-heading" className="font-heading text-body-sm font-semibold">ข้อมูลช่วยตรวจ (OCR)</h3>
                    <p className="text-caption text-subtle-foreground">ใช้ประกอบการตรวจเท่านั้น</p>
                  </div>
                </div>
                <dl className="mt-2 grid min-w-0 grid-cols-1 gap-x-4 gap-y-2 @2xl/page:grid-cols-2">
                  <ReviewFact label="ผู้รับโอน (OCR)" value={activeSlip.ocrExtractedReceiverText ?? "—"} className="@2xl/page:col-span-2" />
                  <ReviewFact label="วันเวลาจากสลิป (OCR)" value={activeSlip.ocrExtractedDateTime ? formatDateTime(activeSlip.ocrExtractedDateTime) : "—"} />
                  <ReviewFact label="เลขอ้างอิง (OCR)" value={activeSlip.ocrExtractedReferenceId ?? "—"} />
                  <ReviewFact
                    label="BOT Mini-QR (จากรูปสลิป)"
                    value={activeSlip.qrTransRef ? `ธนาคาร ${activeSlip.qrSendingBank ?? "-"} · ${activeSlip.qrTransRef}` : "—"}
                    className="@2xl/page:col-span-2"
                  />
                  {activeSlip.apiVerification?.provider && activeSlip.apiVerification.provider !== "none" && (
                    <ReviewFact
                      label={`ผลตรวจ Slip API (${activeSlip.apiVerification.provider})`}
                      value={
                        activeSlip.apiVerification.status === "verified"
                          ? `ผ่าน (${activeSlip.apiVerification.verifiedAmountSatang != null ? `฿${(activeSlip.apiVerification.verifiedAmountSatang / 100).toFixed(2)}` : "-"} · บัญชีผู้รับ: ${activeSlip.apiVerification.receiverMatched ?? "unknown"})`
                          : activeSlip.apiVerification.status === "mismatch"
                            ? `พบความไม่ตรง (${activeSlip.apiVerification.mismatchReasons?.join(", ") || "mismatch"})`
                            : activeSlip.apiVerification.status === "error"
                              ? `ตรวจไม่สำเร็จ (${activeSlip.apiVerification.errorMessage ?? "error"})`
                              : activeSlip.apiVerification.status ?? "—"
                      }
                      className="@2xl/page:col-span-2"
                    />
                  )}
                  <ReviewFact label="หมายเหตุจากสมาชิก" value={activeSlip.memberNote || "—"} className="@2xl/page:col-span-2" />
                </dl>
              </section>
            ) : (
              <EmptyState title="ไม่มีข้อมูลให้ตรวจ" />
            )}

            {collection.status !== "cancelled" && (
              <section aria-labelledby="payment-decision-heading" className="min-w-0 border-t border-border pt-3">
                <h3 id="payment-decision-heading" className="sr-only">การตัดสินใจ</h3>
                {status === "pending_review" && activeSlip && (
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
                    ตรวจสอบโดย {String(payment.reviewedBy) === "000000000000000000000000" ? "ระบบตรวจสลิปอัตโนมัติ" : (reviewer?.name ?? "-")} เมื่อ {payment.reviewedAt ? formatDateTime(payment.reviewedAt) : "-"}
                    {payment.adminReviewNote ? " · หมายเหตุ: " + payment.adminReviewNote : ""}
                  </p>
                )}
                {status !== "pending_review" && status !== "paid" && status !== "rejected" && (
                  <p className="text-body-sm text-subtle-foreground">ยังไม่มีการตัดสินใจที่ต้องดำเนินการสำหรับรายการนี้</p>
                )}
                {status === "pending_review" && !activeSlip && (
                  <p className="text-body-sm text-subtle-foreground">ไม่พบสลิปล่าสุดที่ต้องตรวจสอบ</p>
                )}
              </section>
            )}

            {activeSlip && (
              <details className="border-t border-border pt-2">
                <summary className="min-h-11 cursor-pointer py-2 text-body-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring">
                  อ่านข้อความ OCR เพิ่มเติม
                </summary>
                <p className="break-words whitespace-pre-wrap pb-2 text-body-sm text-subtle-foreground">
                  {activeSlip.ocrRawText ? activeSlip.ocrRawText.slice(0, 300) : "ไม่มีข้อความที่อ่านได้"}
                </p>
              </details>
            )}

            {collection.status !== "cancelled" && (
              <div className="border-t border-border pt-3">
                <ManualResendButton paymentId={String(payment._id)} cohortCode={cohortCode} />
              </div>
            )}
          </div>
        </DataPanel>
      </div>

      {slipHistory.length > 0 && (
        <DataPanel title="ประวัติการส่งสลิป" count={slipHistory.length}>
          <ul className="divide-y divide-border">
            {slipHistory.map((slip) => (
              <li key={String(slip._id)}>
                <Link
                  href={"/api/slips/" + slip._id + "/file"}
                  target="_blank"
                  rel="noreferrer"
                  className="flex min-h-14 items-center justify-between gap-3 px-4 py-3 text-body-sm hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring sm:px-6"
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
    </AdminPage>
  );
}

function ReviewFact({ label, value, className }: { label: string; value: ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0", className)}>
      <dt className="text-caption text-subtle-foreground">{label}</dt>
      <dd className="mt-1 break-words text-body-sm">{value}</dd>
    </div>
  );
}

function MoneyLadderRow({
  label,
  satang,
  value,
  tone = "neutral",
  emphasis = false,
}: {
  label: ReactNode;
  satang?: number;
  value?: ReactNode;
  tone?: "neutral" | "warning";
  emphasis?: boolean;
}) {
  return (
    <div className="flex min-h-10 items-center justify-between gap-4 py-1.5">
      <dt className="min-w-0 text-caption text-subtle-foreground">{label}</dt>
      <dd className={cn(
        "shrink-0 text-right",
        emphasis ? "text-body-lg font-medium" : "text-body-sm",
        tone === "warning" ? "text-warning-foreground" : "text-foreground"
      )}>
        {value ?? (satang != null ? <MoneyAmount satang={satang} /> : "—")}
      </dd>
    </div>
  );
}
