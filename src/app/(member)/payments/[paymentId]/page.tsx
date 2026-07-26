import Link from "next/link";
import { notFound } from "next/navigation";
import mongoose from "mongoose";
import { ArrowLeftIcon, ExternalLinkIcon, QrCodeIcon } from "lucide-react";
import { auth } from "@/auth";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { PaymentStatusBadge } from "@/components/ui/status-badge";
import { FadeIn } from "@/components/motion/fade-in";
import { StaggerItem, StaggerList } from "@/components/motion/stagger";
import { SlipUploadForm } from "@/components/member/slip-upload-form";
import { ApplyCreditForm } from "@/components/member/apply-credit-form";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel, SlipSubmissionModel, UserModel } from "@/lib/db/models";
import { computeCreditApplication } from "@/lib/billing/apply-balance";
import { splitBalanceApplied } from "@/lib/billing/balance-breakdown";
import { getSettings } from "@/lib/settings/get-settings";
import { generatePromptPayQrDataUrl } from "@/lib/qr/promptpay";
import { formatBahtWithUnit } from "@/lib/validation/amount";
import { formatDateTime } from "@/lib/format-date";
import type { PaymentStatus } from "@/lib/constants";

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
  const canPay = status === "unpaid" || status === "rejected";
  const canSubmitSlip = canPay || status === "pending_review";
  const isReplacingPendingSlip = status === "pending_review";
  const { creditAppliedSatang, carriedDebtSatang } = splitBalanceApplied(payment.balanceAppliedSatang);

  // Credit is only offered while the payment is still open. It reaches a payment created
  // before the credit existed — at creation time §18.3 always exhausts credit against the
  // new bill, so anything spendable here arrived later (overpayment or admin adjustment).
  const dbUser = await UserModel.findById(user.id, { balanceSatang: 1 }).lean();
  const balanceSatang = dbUser?.balanceSatang ?? 0;
  const creditApplication = computeCreditApplication(payment.netAmountDueSatang, balanceSatang);
  const canApplyCredit = canPay && creditApplication.creditAppliedSatang > 0;

  let qrDataUrl: string | null = null;
  if (settings.promptPayId && canPay && payment.netAmountDueSatang > 0) {
    qrDataUrl = await generatePromptPayQrDataUrl(settings.promptPayId, payment.netAmountDueSatang);
  }

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-8">
      <FadeIn>
        <div className="flex flex-col gap-3">
          <Link
            href="/dashboard"
            className="inline-flex w-fit items-center gap-1.5 rounded-md text-body-sm text-subtle-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/25"
          >
            <ArrowLeftIcon className="size-4" aria-hidden />
            กลับหน้าหลัก
          </Link>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="font-heading text-h2 text-foreground">{collection.title}</h1>
            <PaymentStatusBadge status={status} dueDate={collection.dueDate} />
          </div>
        </div>
      </FadeIn>

      {/*
        The amount breakdown leads, and "ยอดที่ต้องจ่าย" is the only figure given display
        weight — the rest are context for a number the user has already decided to pay.
        Money is mono + tabular so the column aligns on the decimal.
      */}
      <FadeIn delay={0.05}>
        <Card variant="elevated">
          <CardHeader>
            <CardTitle>รายละเอียดยอดที่ต้องจ่าย</CardTitle>
            {collection.reason && <CardDescription>{collection.reason}</CardDescription>}
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            <div className="flex flex-col gap-1">
              <p className="text-caption text-subtle-foreground">ยอดที่ต้องจ่าย</p>
              <p className="font-money text-display text-foreground">
                {formatBahtWithUnit(payment.netAmountDueSatang)}
              </p>
            </div>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-3 border-t border-border pt-4 text-body-sm sm:grid-cols-3">
              <div className="flex justify-between gap-2 sm:flex-col sm:justify-start">
                <dt className="text-subtle-foreground">ยอดตั้งต้น</dt>
                <dd className="font-money font-medium text-foreground">
                  {formatBahtWithUnit(payment.originalAmountSatang)}
                </dd>
              </div>
              {/*
                Credit and carried debt are never shown as one signed figure — a member
                reading "-100.00" next to a combined label can't tell whether the app
                gave them money back or added last round's shortfall. Only the one that
                actually happened is rendered, with its own label and sign.
              */}
              {creditAppliedSatang > 0 && (
                <div className="flex justify-between gap-2 sm:flex-col sm:justify-start">
                  <dt className="text-subtle-foreground">หักเครดิตคงเหลือ</dt>
                  <dd className="font-money font-medium text-success-foreground">
                    -{formatBahtWithUnit(creditAppliedSatang)}
                  </dd>
                </div>
              )}
              {carriedDebtSatang > 0 && (
                <div className="flex justify-between gap-2 sm:flex-col sm:justify-start">
                  <dt className="text-subtle-foreground">ยอดค้างชำระยกมา</dt>
                  <dd className="font-money font-medium text-destructive">
                    +{formatBahtWithUnit(carriedDebtSatang)}
                  </dd>
                </div>
              )}
              <div className="flex justify-between gap-2 sm:flex-col sm:justify-start">
                <dt className="text-subtle-foreground">ครบกำหนด</dt>
                <dd className="font-medium text-foreground">{formatDateTime(collection.dueDate)}</dd>
              </div>
            </dl>
          </CardContent>
        </Card>
      </FadeIn>

      {status === "rejected" && payment.rejectionReason && (
        <FadeIn delay={0.1}>
          <Alert variant="destructive">
            <AlertDescription>เหตุผลที่ถูกปฏิเสธ: {payment.rejectionReason}</AlertDescription>
          </Alert>
        </FadeIn>
      )}

      {/*
        Placed above the QR deliberately: paying with credit the member already holds should
        be the first option they see, not a footnote under a QR they've started scanning.
      */}
      {canApplyCredit && (
        <FadeIn delay={0.1}>
          <Card>
            <CardHeader>
              <CardTitle>ใช้เครดิตคงเหลือ</CardTitle>
              <CardDescription>
                {creditApplication.fullyCovered
                  ? "เครดิตของคุณครอบคลุมยอดนี้ทั้งหมด ใช้แล้วไม่ต้องโอนเงิน"
                  : "ใช้เครดิตเพื่อลดยอดที่ต้องโอน แล้วโอนส่วนที่เหลือ"}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ApplyCreditForm
                paymentId={String(payment._id)}
                netAmountDueSatang={payment.netAmountDueSatang}
                balanceSatang={balanceSatang}
                creditAppliedSatang={creditApplication.creditAppliedSatang}
              />
            </CardContent>
          </Card>
        </FadeIn>
      )}

      {canSubmitSlip && (
        <FadeIn delay={0.1}>
          <Card>
            <CardHeader>
              <CardTitle>{isReplacingPendingSlip ? "แทนที่สลิปที่ส่งไปแล้ว" : "ช่องทางชำระเงิน"}</CardTitle>
              <CardDescription>สแกน QR หรือโอนผ่าน PromptPay แล้วแนบสลิปด้านล่าง</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {qrDataUrl ? (
                <div className="flex flex-col items-center gap-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={qrDataUrl}
                    alt="PromptPay QR"
                    className="size-60 rounded-md border border-border bg-white p-3 shadow-sm"
                  />
                  <p className="flex items-center gap-1.5 text-body-sm text-subtle-foreground">
                    <QrCodeIcon className="size-4" aria-hidden />
                    PromptPay: <span className="font-money">{settings.promptPayId}</span>
                  </p>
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
        </FadeIn>
      )}

      {canSubmitSlip && (
        <FadeIn delay={0.15}>
          <Card>
            <CardHeader>
              <CardTitle>{isReplacingPendingSlip ? "ส่งสลิปฉบับใหม่" : "แนบสลิปโอนเงิน"}</CardTitle>
              <CardDescription>
                {isReplacingPendingSlip
                  ? "หากแนบผิดไฟล์ คุณสามารถส่งสลิปฉบับใหม่เพื่อแทนที่รายการเดิมได้"
                  : "ระบบจะช่วยอ่านข้อมูลจากสลิปให้อัตโนมัติ แต่กรุณากรอกยอดที่จ่ายเองให้ถูกต้อง"}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <SlipUploadForm
                paymentId={String(payment._id)}
                netAmountDueSatang={payment.netAmountDueSatang}
                isReplacement={isReplacingPendingSlip}
              />
            </CardContent>
          </Card>
        </FadeIn>
      )}

      {status === "pending_review" && (
        <FadeIn delay={0.1}>
          <Alert>
            <AlertDescription>
              สลิปของคุณอยู่ระหว่างการตรวจสอบโดยแอดมิน หากแนบผิดไฟล์ สามารถส่งสลิปฉบับใหม่ด้านบนเพื่อแทนที่ได้
            </AlertDescription>
          </Alert>
        </FadeIn>
      )}

      {slipHistory.length > 0 && (
        <FadeIn delay={0.2}>
          <Card>
            <CardHeader>
              <CardTitle>ประวัติการส่งสลิป</CardTitle>
              <CardDescription>เปิดเพื่อดูไฟล์สลิปที่เคยส่ง</CardDescription>
            </CardHeader>
            <CardContent>
              <StaggerList className="gap-2">
                {slipHistory.map((slip) => (
                  <StaggerItem key={String(slip._id)}>
                    <a
                      href={`/api/slips/${slip._id}/file`}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between gap-3 rounded-md border border-border px-4 py-3 text-body-sm transition-colors outline-none hover:border-primary hover:bg-secondary focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25"
                    >
                      <span className="flex items-center gap-2 text-foreground">
                        <ExternalLinkIcon className="size-4 text-subtle-foreground" aria-hidden />
                        <span className="flex flex-wrap items-center gap-2">
                          {formatDateTime(slip.createdAt)}
                          {String(slip._id) === String(payment.activeSlipSubmissionId) ? (
                            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-caption text-primary">ใช้งานอยู่</span>
                          ) : slip.supersededAt ? (
                            <span className="rounded-full bg-secondary px-2 py-0.5 text-caption text-subtle-foreground">ถูกแทนที่</span>
                          ) : null}
                        </span>
                      </span>
                      <span className="font-money font-medium text-foreground">
                        {formatBahtWithUnit(slip.submittedPaidAmountSatang)}
                      </span>
                    </a>
                  </StaggerItem>
                ))}
              </StaggerList>
            </CardContent>
          </Card>
        </FadeIn>
      )}
    </main>
  );
}
