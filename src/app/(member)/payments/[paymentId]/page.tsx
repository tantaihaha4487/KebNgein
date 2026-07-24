import { notFound } from "next/navigation";
import mongoose from "mongoose";
import { auth } from "@/auth";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { SlipUploadForm } from "@/components/member/slip-upload-form";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel, SlipSubmissionModel } from "@/lib/db/models";
import { getSettings } from "@/lib/settings/get-settings";
import { generatePromptPayQrDataUrl } from "@/lib/qr/promptpay";
import { formatBahtWithUnit } from "@/lib/validation/amount";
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

function isOverdue(status: PaymentStatus, dueDate: Date): boolean {
  return (status === "unpaid" || status === "rejected") && dueDate.getTime() < Date.now();
}

export default async function PaymentDetailPage({ params }: { params: Promise<{ paymentId: string }> }) {
  const { paymentId } = await params;
  if (!mongoose.isValidObjectId(paymentId)) notFound();

  const session = await auth();
  const user = session!.user;

  await dbConnect();
  const payment = await PaymentModel.findById(paymentId).lean();
  if (!payment || String(payment.userId) !== user.id) notFound();

  const collection = await CollectionModel.findById(payment.collectionId).lean();
  if (!collection) notFound();

  const slipHistory = await SlipSubmissionModel.find({ paymentId: payment._id }).sort({ createdAt: -1 }).lean();
  const settings = await getSettings();

  const status = payment.status as PaymentStatus;
  const displayStatus: PaymentStatus = isOverdue(status, collection.dueDate) ? "overdue" : status;
  const canSubmitSlip = status === "unpaid" || status === "rejected";

  let qrDataUrl: string | null = null;
  if (settings.promptPayId && canSubmitSlip && payment.netAmountDueSatang > 0) {
    qrDataUrl = await generatePromptPayQrDataUrl(settings.promptPayId, payment.netAmountDueSatang);
  }

  return (
    <main className="flex flex-1 flex-col gap-4 px-4 py-6">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">{collection.title}</h1>
        <Badge variant={PAYMENT_STATUS_VARIANTS[displayStatus]}>{PAYMENT_STATUS_LABELS[displayStatus]}</Badge>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>รายละเอียดยอดที่ต้องจ่าย</CardTitle>
          {collection.reason && <CardDescription>{collection.reason}</CardDescription>}
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div>
            <p className="text-muted-foreground">ยอดตั้งต้น</p>
            <p className="font-medium">{formatBahtWithUnit(payment.originalAmountSatang)}</p>
          </div>
          <div>
            <p className="text-muted-foreground">ปรับเครดิต/หนี้</p>
            <p className="font-medium">
              {payment.balanceAppliedSatang === 0 ? "-" : formatBahtWithUnit(payment.balanceAppliedSatang)}
            </p>
          </div>
          <div>
            <p className="text-muted-foreground">ยอดที่ต้องจ่าย</p>
            <p className="font-medium">{formatBahtWithUnit(payment.netAmountDueSatang)}</p>
          </div>
          <div>
            <p className="text-muted-foreground">ครบกำหนด</p>
            <p className="font-medium">{formatDateTime(collection.dueDate)}</p>
          </div>
        </CardContent>
      </Card>

      {status === "rejected" && payment.rejectionReason && (
        <Alert variant="destructive">
          <AlertDescription>เหตุผลที่ถูกปฏิเสธ: {payment.rejectionReason}</AlertDescription>
        </Alert>
      )}

      {canSubmitSlip && (
        <Card>
          <CardHeader>
            <CardTitle>ช่องทางชำระเงิน</CardTitle>
            <CardDescription>สแกน QR หรือโอนผ่าน PromptPay แล้วแนบสลิปด้านล่าง</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {qrDataUrl ? (
              <div className="flex flex-col items-center gap-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={qrDataUrl} alt="PromptPay QR" className="h-56 w-56 rounded-md border bg-white p-2" />
                <p className="text-sm text-muted-foreground">PromptPay: {settings.promptPayId}</p>
              </div>
            ) : (
              <Alert>
                <AlertDescription>
                  {settings.promptPayId
                    ? "ไม่สามารถสร้าง QR ได้ในขณะนี้ กรุณาโอนเงินตามเลข PromptPay ด้านล่างแล้วแนบสลิป"
                    : "ยังไม่ได้ตั้งค่า PromptPay กรุณาติดต่อแอดมิน"}
                </AlertDescription>
              </Alert>
            )}
          </CardContent>
        </Card>
      )}

      {canSubmitSlip && (
        <Card>
          <CardHeader>
            <CardTitle>แนบสลิปโอนเงิน</CardTitle>
            <CardDescription>ระบบจะช่วยอ่านข้อมูลจากสลิปให้อัตโนมัติ แต่กรุณากรอกยอดที่จ่ายเองให้ถูกต้อง</CardDescription>
          </CardHeader>
          <CardContent>
            <SlipUploadForm paymentId={String(payment._id)} netAmountDueSatang={payment.netAmountDueSatang} />
          </CardContent>
        </Card>
      )}

      {status === "pending_review" && (
        <Alert>
          <AlertDescription>สลิปของคุณอยู่ระหว่างการตรวจสอบโดยแอดมิน</AlertDescription>
        </Alert>
      )}

      {slipHistory.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>ประวัติการส่งสลิป</CardTitle>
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
