import Link from "next/link";
import { notFound } from "next/navigation";
import mongoose from "mongoose";
import { ArrowDownIcon, ArrowLeftIcon, ExternalLinkIcon } from "lucide-react";
import { requireActiveMemberPage } from "@/lib/auth/page-session";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { MoneyAmount } from "@/components/ui/money-amount";
import { PaymentStatusBadge } from "@/components/ui/status-badge";
import { FadeIn } from "@/components/motion/fade-in";
import { StaggerItem, StaggerList } from "@/components/motion/stagger";
import { SlipUploadForm } from "@/components/member/slip-upload-form";
import { ApplyCreditForm } from "@/components/member/apply-credit-form";
import { PromptPayActions } from "@/components/member/promptpay-actions";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel, SlipSubmissionModel, UserModel } from "@/lib/db/models";
import { computeCreditApplication } from "@/lib/billing/apply-balance";
import { splitBalanceApplied } from "@/lib/billing/balance-breakdown";
import { getCohortSettings } from "@/lib/cohorts";
import { generatePromptPayQrDataUrl } from "@/lib/qr/promptpay";
import { formatDateTime } from "@/lib/format-date";
import type { PaymentStatus } from "@/lib/constants";

export default async function PaymentDetailPage({ params }: { params: Promise<{ paymentId: string }> }) {
  const { paymentId } = await params;
  if (!mongoose.isValidObjectId(paymentId)) notFound();

  const user = await requireActiveMemberPage();
  if (!user.groupId) notFound();

  await dbConnect();
  const payment = await PaymentModel.findOne({ _id: paymentId, groupId: user.groupId, userId: user.id }).lean();
  if (!payment || String(payment.userId) !== user.id) notFound();

  const collection = await CollectionModel.findOne({ _id: payment.collectionId, groupId: user.groupId }).lean();
  if (!collection) notFound();

  const slipHistory = await SlipSubmissionModel.find({ paymentId: payment._id, groupId: user.groupId }).sort({ createdAt: -1 }).lean();
  const activeSlip = slipHistory.find((slip) => String(slip._id) === String(payment.activeSlipSubmissionId)) ?? null;
  const settings = await getCohortSettings(user.groupId);

  const status = payment.status as PaymentStatus;
  const cancelled = collection.status === "cancelled";
  const canPay = !cancelled && (status === "unpaid" || status === "rejected");
  const canSubmitSlip = !cancelled && (canPay || status === "pending_review");
  const isReplacingPendingSlip = !cancelled && status === "pending_review";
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
            className="inline-flex min-h-11 w-fit items-center gap-1.5 rounded-md px-2 text-body-sm text-subtle-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/25"
          >
            <ArrowLeftIcon className="size-4" aria-hidden />
            กลับหน้าหลัก
          </Link>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="font-heading text-h2 text-foreground">{collection.title}</h1>
            <PaymentStatusBadge status={status} dueDate={collection.dueDate} collectionStatus={collection.status} />
          </div>
        </div>
      </FadeIn>

      {cancelled && (
        <FadeIn delay={0.05}>
          <Alert role="status" className="border-destructive/30 bg-destructive/[0.06]">
            <AlertDescription className="text-destructive-hover">
              รายการนี้ถูกยกเลิกแล้ว จึงไม่สามารถส่งสลิป ใช้เครดิต หรือดำเนินการชำระเงินต่อได้ คุณยังดูยอดและประวัติเดิมได้
            </AlertDescription>
          </Alert>
        </FadeIn>
      )}

      {!cancelled && status === "pending_review" && (
        <FadeIn delay={0.05}>
          <Alert role="status" aria-live="polite">
            <AlertDescription className="flex flex-col gap-1">
              <span className="font-semibold text-foreground">สลิปรอตรวจสอบ — ไม่ต้องดำเนินการเพิ่ม</span>
              <span>แอดมินกำลังตรวจสอบรายการนี้ หากแนบผิดไฟล์จึงค่อยเปิดตัวเลือกส่งสลิปใหม่ด้านล่าง</span>
            </AlertDescription>
          </Alert>
        </FadeIn>
      )}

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
              <MoneyAmount
                satang={payment.netAmountDueSatang}
                className="text-display text-foreground"
              />
            </div>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-3 border-t border-border pt-4 text-body-sm sm:grid-cols-3">
              <div className="flex justify-between gap-2 sm:flex-col sm:justify-start">
                <dt className="text-subtle-foreground">ยอดตั้งต้น</dt>
                <dd className="font-medium text-foreground">
                  <MoneyAmount satang={payment.originalAmountSatang} />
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
                  <dd className="font-medium text-success-foreground">
                    <MoneyAmount satang={-creditAppliedSatang} />
                  </dd>
                </div>
              )}
              {carriedDebtSatang > 0 && (
                <div className="flex justify-between gap-2 sm:flex-col sm:justify-start">
                  <dt className="text-subtle-foreground">ยอดค้างชำระยกมา</dt>
                  <dd className="font-medium text-destructive">
                    <MoneyAmount satang={carriedDebtSatang} showPlus />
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

      {status === "pending_review" && activeSlip && (
        <FadeIn delay={0.08}>
          <Card>
            <CardHeader>
              <CardTitle>สลิปที่ส่งล่าสุด</CardTitle>
              <CardDescription>รายการที่แอดมินกำลังตรวจสอบ</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 text-body-sm">
              <dl className="grid gap-2 sm:grid-cols-2">
                <div>
                  <dt className="text-subtle-foreground">ยอดที่แจ้ง</dt>
                  <dd className="font-medium"><MoneyAmount satang={activeSlip.submittedPaidAmountSatang} /></dd>
                </div>
                <div>
                  <dt className="text-subtle-foreground">ส่งเมื่อ</dt>
                  <dd className="font-medium">{formatDateTime(activeSlip.createdAt)}</dd>
                </div>
                {activeSlip.memberNote && (
                  <div className="sm:col-span-2">
                    <dt className="text-subtle-foreground">หมายเหตุที่ส่ง</dt>
                    <dd className="break-words font-medium">{activeSlip.memberNote}</dd>
                  </div>
                )}
              </dl>
              <a
                href={`/api/slips/${activeSlip._id}/file`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-11 w-fit items-center rounded-md border border-border px-3 text-body-sm font-medium text-foreground outline-none hover:bg-secondary focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25"
              >
                เปิดสลิปที่ส่ง
              </a>
            </CardContent>
          </Card>
        </FadeIn>
      )}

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

      {canPay && (
        <FadeIn delay={0.1}>
          <Card>
            <CardHeader>
              <CardTitle>1 โอนเงิน</CardTitle>
              <CardDescription>สแกน QR หรือโอนผ่าน PromptPay แล้วแนบสลิปด้านล่าง</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {qrDataUrl ? (
                <div className="flex flex-col items-center gap-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={qrDataUrl}
                    alt="QR PromptPay สำหรับยอดที่ต้องจ่าย"
                    className="size-60 rounded-md border border-border bg-white p-3 shadow-sm"
                  />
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
              {settings.promptPayId && (
                <PromptPayActions
                  promptPayId={settings.promptPayId}
                  amountSatang={payment.netAmountDueSatang}
                  qrDataUrl={qrDataUrl}
                />
              )}
              {canSubmitSlip && !isReplacingPendingSlip && (
                <a
                  href="#slip-upload-step"
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-border px-4 text-body-sm font-medium text-foreground outline-none transition-colors hover:bg-secondary focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25"
                >
                  <ArrowDownIcon className="size-4" aria-hidden />
                  โอนแล้ว ไปแนบสลิป
                </a>
              )}
            </CardContent>
          </Card>
        </FadeIn>
      )}

      {canSubmitSlip && !isReplacingPendingSlip && (
        <FadeIn delay={0.15}>
          <Card id="slip-upload-step" className="scroll-mt-32">
            <CardHeader>
              <CardTitle>2 แนบสลิปโอนเงิน</CardTitle>
              <CardDescription>ระบบจะช่วยอ่านข้อมูลจากสลิปให้อัตโนมัติ แต่กรุณากรอกยอดที่จ่ายเองให้ถูกต้อง</CardDescription>
            </CardHeader>
            <CardContent>
              <SlipUploadForm
                paymentId={String(payment._id)}
                netAmountDueSatang={payment.netAmountDueSatang}
              />
            </CardContent>
          </Card>
        </FadeIn>
      )}

      {isReplacingPendingSlip && (
        <FadeIn delay={0.15}>
          <details className="rounded-md border border-border bg-card p-4 open:space-y-4">
            <summary className="min-h-11 cursor-pointer rounded-sm py-2 text-body-sm font-medium text-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/25">
              ส่งสลิปใหม่ (เฉพาะกรณีแนบผิดไฟล์)
            </summary>
            <p className="text-body-sm text-subtle-foreground">
              การส่งสลิปใหม่จะแทนที่สลิปที่กำลังรอตรวจสอบ ใช้ตัวเลือกนี้เมื่อสลิปเดิมผิดไฟล์หรือข้อมูลไม่ถูกต้องเท่านั้น
            </p>
            <SlipUploadForm
              paymentId={String(payment._id)}
              netAmountDueSatang={payment.netAmountDueSatang}
              isReplacement
            />
          </details>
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
                        {slip.memberNote &&
                          (status !== "pending_review" || String(slip._id) !== String(payment.activeSlipSubmissionId)) && (
                          <span className="basis-full text-caption text-subtle-foreground">หมายเหตุ: {slip.memberNote}</span>
                        )}
                      </span>
                      <MoneyAmount satang={slip.submittedPaidAmountSatang} className="font-medium text-foreground" />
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
