import { requireCohortAdminPage } from "@/lib/auth/page-session";
import { notFound } from "next/navigation";
import mongoose from "mongoose";
import { CollectionStatusBadge, PaymentStatusBadge } from "@/components/ui/status-badge";
import { Badge } from "@/components/ui/badge";
import { MoneyAmount } from "@/components/ui/money-amount";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { PaymentReviewActions } from "@/components/admin/payment-review-actions";
import { ManualResendButton } from "@/components/admin/manual-resend-button";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel, SlipSubmissionModel, UserModel } from "@/lib/db/models";
import { getDisplayPaymentStatus } from "@/lib/billing/overdue";
import { formatDateTime } from "@/lib/format-date";
import type { PaymentStatus } from "@/lib/constants";
import { ArchivedCohortBanner } from "@/components/cohort/archived-cohort-banner";

export default async function AdminPaymentDetailPage({ params }: { params: Promise<{ cohort: string; paymentId: string }> }) {
  const { cohort: cohortCode, paymentId } = await params;
  const { cohort: adminCohort, groupId } = await requireCohortAdminPage(cohortCode);
  if (!mongoose.isValidObjectId(paymentId)) notFound();

  await dbConnect();
  const payment = await PaymentModel.findOne({ _id: paymentId, groupId }).lean();
  if (!payment) notFound();

  const collection = await CollectionModel.findOne({ _id: payment.collectionId, groupId }).lean();
  if (!collection) notFound();

  const member = collection.memberSnapshot.find(
    (m) => String(m.studentRecordId) === String(payment.studentRecordId)
  );

  const [slipHistory, reviewer] = await Promise.all([
    SlipSubmissionModel.find({ paymentId: payment._id, groupId }).sort({ createdAt: -1 }).lean(),
    payment.reviewedBy
      ? UserModel.findOne({
          _id: payment.reviewedBy,
          $or: [{ groupId }, { isSuperAdmin: true }],
        }, { name: 1 }).lean()
      : null,
  ]);
  const activeSlip = slipHistory.find((s) => String(s._id) === String(payment.activeSlipSubmissionId)) ?? null;
  const amountDifferenceSatang = activeSlip
    ? activeSlip.submittedPaidAmountSatang - payment.netAmountDueSatang
    : 0;

  const status = getDisplayPaymentStatus(payment.status as PaymentStatus, collection.dueDate);

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8">
      <ArchivedCohortBanner status={adminCohort.status} />
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="font-heading text-h2 text-foreground">{collection.title}</h1>
          <p className="text-sm text-muted-foreground">
            {member?.name ?? "-"} · {member?.studentId ?? "-"}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {collection.status !== "cancelled" && <ManualResendButton paymentId={String(payment._id)} cohortCode={cohortCode} />}
          <PaymentStatusBadge status={payment.status as PaymentStatus} dueDate={collection.dueDate} collectionStatus={collection.status} />
        </div>
      </div>

      {collection.status === "cancelled" && (
        <Alert role="status" className="border-destructive/30 bg-destructive/[0.06]">
          <AlertDescription className="flex flex-col gap-1 text-destructive-hover">
            <CollectionStatusBadge status="cancelled" />
            <span>รายการนี้ถูกยกเลิกแล้วและถูกแช่แข็ง จึงไม่สามารถอนุมัติ ปฏิเสธ หรือส่งแจ้งเตือนซ้ำได้</span>
          </AlertDescription>
        </Alert>
      )}

      {(payment.duplicateWarning?.imageHash || payment.duplicateWarning?.referenceId) && (
        <Alert variant="destructive">
          <AlertDescription>
            สงสัยว่าเป็นสลิปซ้ำ:
            {payment.duplicateWarning?.imageHash ? " รูปภาพตรงกับสลิปอื่น" : ""}
            {payment.duplicateWarning?.referenceId ? " เลขที่รายการตรงกับสลิปอื่น" : ""}
          </AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>ยอดเงิน</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div>
            <p className="text-muted-foreground">ยอดตั้งต้น</p>
            <p className="font-medium"><MoneyAmount satang={payment.originalAmountSatang} /></p>
          </div>
          <div>
            <p className="text-muted-foreground">ยอดที่ต้องจ่าย</p>
            <p className="font-medium"><MoneyAmount satang={payment.netAmountDueSatang} /></p>
          </div>
          <div>
            <p className="text-muted-foreground">ยอดที่แจ้งโอน</p>
            <p className="font-medium">
              {activeSlip ? <MoneyAmount satang={activeSlip.submittedPaidAmountSatang} /> : "-"}
            </p>
          </div>
          <div>
            <p className="text-muted-foreground">ยอดที่อนุมัติจริง</p>
            <p className="font-medium">{payment.paidAmountSatang > 0 ? <MoneyAmount satang={payment.paidAmountSatang} /> : "-"}</p>
          </div>
        </CardContent>
      </Card>

      {activeSlip && amountDifferenceSatang !== 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-warning/40 bg-warning/[0.08] px-4 py-3 text-body-sm" role="note">
          <Badge variant="destructive">ยอดที่แจ้งไม่ตรง</Badge>
          <p className="text-warning-foreground">
            {amountDifferenceSatang < 0 ? "ยอดที่แจ้งขาดจากยอดที่ต้องจ่าย" : "ยอดที่แจ้งเกินยอดที่ต้องจ่าย"}{" "}
            <MoneyAmount satang={Math.abs(amountDifferenceSatang)} />
          </p>
        </div>
      )}

      {activeSlip && (
        <Card>
          <CardHeader>
            <CardTitle>สลิปล่าสุด</CardTitle>
            <CardDescription>ส่งเมื่อ {formatDateTime(activeSlip.createdAt)}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 sm:flex-row">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`/api/slips/${activeSlip._id}/file`}
              alt="สลิปโอนเงิน"
              className="h-80 w-fit max-w-full rounded-md border object-contain"
            />
            <div className="flex flex-1 flex-col gap-2 text-sm">
              <p>
                <span className="text-muted-foreground">ข้อความที่อ่านได้: </span>
                {activeSlip.ocrRawText ? activeSlip.ocrRawText.slice(0, 300) : "ไม่มีข้อมูล OCR"}
              </p>
              <p>
                <span className="text-muted-foreground">ยอดเงินที่ OCR อ่านได้: </span>
                {activeSlip.ocrExtractedAmountSatang != null ? (
                  <MoneyAmount satang={activeSlip.ocrExtractedAmountSatang} />
                ) : (
                  "-"
                )}
              </p>
              <p>
                <span className="text-muted-foreground">วันเวลาที่ OCR อ่านได้: </span>
                {activeSlip.ocrExtractedDateTime ? formatDateTime(activeSlip.ocrExtractedDateTime) : "-"}
              </p>
              <p>
                <span className="text-muted-foreground">เลขที่รายการ: </span>
                {activeSlip.ocrExtractedReferenceId ?? "-"}
              </p>
              <p>
                <span className="text-muted-foreground">ผู้รับโอน: </span>
                {activeSlip.ocrExtractedReceiverText ?? "-"}
              </p>
              {activeSlip.memberNote && (
                <p>
                  <span className="text-muted-foreground">หมายเหตุจากสมาชิก: </span>
                  {activeSlip.memberNote}
                </p>
              )}
            </div>
          </CardContent>
          {collection.status !== "cancelled" && status === "pending_review" && (
            <CardContent>
              <PaymentReviewActions
                key={String(activeSlip._id)}
                slipSubmissionId={String(activeSlip._id)}
                paymentId={String(payment._id)}
                cohortCode={cohortCode}
                netAmountDueSatang={payment.netAmountDueSatang}
                suggestedPaidAmountSatang={activeSlip.submittedPaidAmountSatang}
              />
            </CardContent>
          )}
        </Card>
      )}

      {status === "rejected" && payment.rejectionReason && (
        <Alert variant="destructive">
          <AlertDescription>เหตุผลที่ปฏิเสธ: {payment.rejectionReason}</AlertDescription>
        </Alert>
      )}

      {(status === "paid" || status === "rejected") && (
        <p className="text-sm text-muted-foreground">
          ตรวจสอบโดย {reviewer?.name ?? "-"} เมื่อ {payment.reviewedAt ? formatDateTime(payment.reviewedAt) : "-"}
          {payment.adminReviewNote ? ` · หมายเหตุ: ${payment.adminReviewNote}` : ""}
        </p>
      )}

      {slipHistory.length > 1 && (
        <Card>
          <CardHeader>
            <CardTitle>ประวัติการส่งสลิปทั้งหมด</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {slipHistory.map((slip) => (
              <a
                key={String(slip._id)}
                href={`/api/slips/${slip._id}/file`}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-between rounded-md border px-3 py-2 text-sm hover:bg-secondary"
              >
                <span>{formatDateTime(slip.createdAt)}</span>
                <MoneyAmount satang={slip.submittedPaidAmountSatang} />
              </a>
            ))}
          </CardContent>
        </Card>
      )}
    </main>
  );
}
