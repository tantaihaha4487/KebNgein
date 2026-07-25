import { notFound } from "next/navigation";
import mongoose from "mongoose";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { PaymentReviewActions } from "@/components/admin/payment-review-actions";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel, SlipSubmissionModel, UserModel } from "@/lib/db/models";
import { getDisplayPaymentStatus } from "@/lib/billing/overdue";
import { formatBahtWithUnit, satangToBaht } from "@/lib/validation/amount";
import { formatDateTime } from "@/lib/format-date";
import type { PaymentStatus } from "@/lib/constants";

const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  unpaid: "ยังไม่จ่าย",
  pending_review: "รอตรวจสอบ",
  paid: "จ่ายแล้ว",
  paid_by_credit: "จ่ายด้วยเครดิต",
  rejected: "ถูกปฏิเสธ",
  overdue: "เกินกำหนด",
};

const PAYMENT_STATUS_VARIANTS: Record<PaymentStatus, "outline" | "destructive" | "default"> = {
  unpaid: "outline",
  pending_review: "default",
  paid: "default",
  paid_by_credit: "default",
  rejected: "destructive",
  overdue: "destructive",
};

export default async function AdminPaymentDetailPage({ params }: { params: Promise<{ paymentId: string }> }) {
  const { paymentId } = await params;
  if (!mongoose.isValidObjectId(paymentId)) notFound();

  await dbConnect();
  const payment = await PaymentModel.findById(paymentId).lean();
  if (!payment) notFound();

  const collection = await CollectionModel.findById(payment.collectionId).lean();
  if (!collection) notFound();

  const member = collection.memberSnapshot.find(
    (m) => String(m.studentRecordId) === String(payment.studentRecordId)
  );

  const [slipHistory, reviewer] = await Promise.all([
    SlipSubmissionModel.find({ paymentId: payment._id }).sort({ createdAt: -1 }).lean(),
    payment.reviewedBy ? UserModel.findById(payment.reviewedBy, { name: 1 }).lean() : null,
  ]);
  const activeSlip = slipHistory.find((s) => String(s._id) === String(payment.activeSlipSubmissionId)) ?? null;

  const status = getDisplayPaymentStatus(payment.status as PaymentStatus, collection.dueDate);

  return (
    <main className="flex flex-1 flex-col gap-4 px-4 py-6">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold">{collection.title}</h1>
          <p className="text-sm text-muted-foreground">
            {member?.name ?? "-"} · {member?.studentId ?? "-"}
          </p>
        </div>
        <Badge variant={PAYMENT_STATUS_VARIANTS[status]}>{PAYMENT_STATUS_LABELS[status]}</Badge>
      </div>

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
            <p className="font-medium">{formatBahtWithUnit(payment.originalAmountSatang)}</p>
          </div>
          <div>
            <p className="text-muted-foreground">ยอดที่ต้องจ่าย</p>
            <p className="font-medium">{formatBahtWithUnit(payment.netAmountDueSatang)}</p>
          </div>
          <div>
            <p className="text-muted-foreground">ยอดที่แจ้งโอน</p>
            <p className="font-medium">
              {activeSlip ? formatBahtWithUnit(activeSlip.submittedPaidAmountSatang) : "-"}
            </p>
          </div>
          <div>
            <p className="text-muted-foreground">ยอดที่อนุมัติจริง</p>
            <p className="font-medium">{payment.paidAmountSatang > 0 ? formatBahtWithUnit(payment.paidAmountSatang) : "-"}</p>
          </div>
        </CardContent>
      </Card>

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
                {activeSlip.ocrExtractedAmountSatang != null
                  ? `${satangToBaht(activeSlip.ocrExtractedAmountSatang)} บาท`
                  : "-"}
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
          {status === "pending_review" && (
            <CardContent>
              <PaymentReviewActions
                paymentId={String(payment._id)}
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
                className="flex items-center justify-between rounded-md border px-3 py-2 text-sm hover:bg-accent"
              >
                <span>{formatDateTime(slip.createdAt)}</span>
                <span>{formatBahtWithUnit(slip.submittedPaidAmountSatang)}</span>
              </a>
            ))}
          </CardContent>
        </Card>
      )}
    </main>
  );
}
