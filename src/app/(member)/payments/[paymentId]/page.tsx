import { memberPaymentsPaymentIdPageMessages as messages } from "@/i18n/messages/th/payments/app";

import Link from "next/link";
import { reportLink } from "@/components/problem-reports/report-display";
import { memberReportsPath } from "@/lib/problem-reports/contract";
import { problemReportMessages } from "@/i18n/messages/th/common/problem-reports";
import { notFound } from "next/navigation";
import mongoose from "mongoose";
import { ArrowLeftIcon, ExternalLinkIcon } from "lucide-react";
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
import { resolveCollectionPaymentDestination } from "@/lib/payment-destination/resolve";
import { generatePromptPayQrDataUrl } from "@/lib/qr/promptpay";
import { formatDateTime } from "@/lib/format-date";
import type { PaymentStatus } from "@/lib/constants";
import { apiMemberPaymentsPaymentIdSlipRouteMessages as uploadMessages } from "@/i18n/messages/th/payments/api-member";
import { getSlipReviewUploadCount, MAX_SLIP_UPLOADS_PER_REVIEW } from "@/lib/validation/slip-review-limit";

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
  const settings = resolveCollectionPaymentDestination(collection, await getCohortSettings(user.groupId));

  const status = payment.status as PaymentStatus;
  const cancelled = collection.status === "cancelled";
  const canPay = !cancelled && (status === "unpaid" || status === "rejected");
  const canSubmitSlip = !cancelled && (canPay || status === "pending_review");
  const isReplacingPendingSlip = !cancelled && status === "pending_review";
  const slipReplacementLimitReached = getSlipReviewUploadCount(payment) >= MAX_SLIP_UPLOADS_PER_REVIEW;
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
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8">
      <FadeIn>
        <div className="flex flex-col gap-3">
          <Link
            href="/dashboard"
            className="inline-flex min-h-11 w-fit items-center gap-1.5 rounded-md px-2 text-body-sm text-subtle-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring"
          >
            <ArrowLeftIcon className="size-4" aria-hidden />{messages.copy}</Link>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="font-heading text-h2 text-foreground">{collection.title}</h1>
            {!cancelled && (
              <PaymentStatusBadge status={status} dueDate={collection.dueDate} collectionStatus={collection.status} />
            )}
          </div>
          <Link className={reportLink} href={`${memberReportsPath}/new?paymentId=${paymentId}`}>
            {problemReportMessages.paymentShortcut}
          </Link>
        </div>
      </FadeIn>

      {cancelled && (
        <FadeIn delay={0.05}>
          <Alert role="status" className="border-destructive/30 bg-destructive/[0.06]">
            <AlertDescription className="text-destructive-hover">{messages.copy2}</AlertDescription>
          </Alert>
        </FadeIn>
      )}

      {!cancelled && status === "pending_review" && (
        <FadeIn delay={0.05}>
          <Alert role="status" aria-live="polite">
            <AlertDescription>{slipReplacementLimitReached ? uploadMessages.reviewUploadLimit : messages.copy3}</AlertDescription>
          </Alert>
        </FadeIn>
      )}

      {/*
        The amount breakdown leads, and "ยอดค้าง" is the only figure given display
        weight — the rest are context for a number the user has already decided to pay.
        Money is mono + tabular so the column aligns on the decimal.
      */}
      <FadeIn delay={0.05}>
        <Card variant="elevated" className="gap-3">
          <CardHeader className="gap-1 px-4 py-4 sm:px-6">
            <CardTitle>{messages.copy4}</CardTitle>
            {collection.reason && <CardDescription>{collection.reason}</CardDescription>}
          </CardHeader>
          <CardContent className="flex flex-col gap-3 px-4 pb-4 sm:px-6 sm:pb-5">
            <MoneyAmount
              satang={payment.netAmountDueSatang}
              className="text-h1 text-foreground"
            />
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-border pt-3 text-body-sm sm:grid-cols-4">
              <div className="flex min-w-0 flex-col gap-1">
                <dt className="text-subtle-foreground">{messages.copy5}</dt>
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
                <div className="flex min-w-0 flex-col gap-1">
                  <dt className="text-subtle-foreground">{messages.copy6}</dt>
                  <dd className="font-medium text-success-foreground">
                    <MoneyAmount satang={-creditAppliedSatang} />
                  </dd>
                </div>
              )}
              {carriedDebtSatang > 0 && (
                <div className="flex min-w-0 flex-col gap-1">
                  <dt className="text-subtle-foreground">{messages.copy7}</dt>
                  <dd className="font-medium text-destructive">
                    <MoneyAmount satang={carriedDebtSatang} showPlus />
                  </dd>
                </div>
              )}
              <div className="flex min-w-0 flex-col gap-1">
                <dt className="text-subtle-foreground">{messages.copy8}</dt>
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
              <CardTitle>{messages.copy9}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 text-body-sm">
              <dl className="grid gap-2 sm:grid-cols-2">
                <div>
                  <dt className="text-subtle-foreground">{messages.copy10}</dt>
                  <dd className="font-medium"><MoneyAmount satang={activeSlip.submittedPaidAmountSatang} /></dd>
                </div>
                <div>
                  <dt className="text-subtle-foreground">{messages.submit}</dt>
                  <dd className="font-medium">{formatDateTime(activeSlip.createdAt)}</dd>
                </div>
                {activeSlip.memberNote && (
                  <div className="sm:col-span-2">
                    <dt className="text-subtle-foreground">{messages.copy11}</dt>
                    <dd className="break-words font-medium">{activeSlip.memberNote}</dd>
                  </div>
                )}
              </dl>
              <a
                href={`/api/slips/${activeSlip._id}/file`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-11 w-fit items-center rounded-md border border-border px-3 text-body-sm font-medium text-foreground outline-none hover:bg-secondary focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring"
              >{messages.copy12}</a>
            </CardContent>
          </Card>
        </FadeIn>
      )}

      {status === "rejected" && payment.rejectionReason && (
        <FadeIn delay={0.1}>
          <Alert variant="destructive">
            <AlertDescription>{messages.copy13}{payment.rejectionReason}</AlertDescription>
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
              <CardTitle>{messages.copy14}</CardTitle>
              <CardDescription>
                {creditApplication.fullyCovered
                  ? messages.text
                  : messages.text2}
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
        <div className="grid min-w-0 gap-4 xl:grid-cols-2 xl:items-stretch">
          <FadeIn delay={0.1}>
            <Card className="h-full gap-3">
              <CardHeader className="px-4 py-4 sm:px-6">
                <CardTitle>{messages.copy15}</CardTitle>
                <CardDescription>{messages.copy16}</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4 px-4 pb-4 sm:px-6 sm:pb-5">
                <PromptPayActions
                  promptPayId={settings.promptPayId ?? null}
                  promptPayRecipientName={settings.promptPayRecipientName ?? null}
                  bankName={settings.bankName ?? null}
                  bankAccountNumber={settings.bankAccountNumber ?? null}
                  bankAccountName={settings.bankAccountName ?? null}
                  amountSatang={payment.netAmountDueSatang}
                  qrDataUrl={qrDataUrl}
                />
              </CardContent>
            </Card>
          </FadeIn>

          {canSubmitSlip && !isReplacingPendingSlip && (
            <FadeIn delay={0.15}>
              <Card id="slip-upload-step" className="h-full gap-3 scroll-mt-32">
                <CardHeader className="px-4 py-4 sm:px-6">
                  <CardTitle>{messages.copy17}</CardTitle>
                  <CardDescription>{messages.copy18}</CardDescription>
                </CardHeader>
                <CardContent className="px-4 pb-4 sm:px-6 sm:pb-5">
                  <SlipUploadForm
                    paymentId={String(payment._id)}
                    netAmountDueSatang={payment.netAmountDueSatang}
                  />
                </CardContent>
              </Card>
            </FadeIn>
          )}
        </div>
      )}

      {canSubmitSlip && !isReplacingPendingSlip && !canPay && (
        <FadeIn delay={0.15}>
          <Card id="slip-upload-step" className="scroll-mt-32">
            <CardHeader>
              <CardTitle>{messages.copy17}</CardTitle>
              <CardDescription>{messages.copy18}</CardDescription>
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

      {isReplacingPendingSlip && !slipReplacementLimitReached && (
        <FadeIn delay={0.15}>
          <details className="rounded-md border border-border bg-card p-4 open:space-y-4">
            <summary className="min-h-11 cursor-pointer rounded-sm py-2 text-body-sm font-medium text-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring">{messages.submit2}</summary>
            <p className="text-body-sm text-subtle-foreground">{messages.copy19}</p>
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
              <CardTitle>{messages.copy20}</CardTitle>
            </CardHeader>
            <CardContent>
              <StaggerList className="gap-2">
                {slipHistory.map((slip) => (
                  <StaggerItem key={String(slip._id)}>
                    <a
                      href={`/api/slips/${slip._id}/file`}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between gap-3 rounded-md border border-border px-4 py-3 text-body-sm transition-colors outline-none hover:border-primary hover:bg-secondary focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring"
                    >
                      <span className="flex items-center gap-2 text-foreground">
                        <ExternalLinkIcon className="size-4 text-subtle-foreground" aria-hidden />
                        <span className="flex flex-wrap items-center gap-2">
                          {formatDateTime(slip.createdAt)}
                          {slip.supersededAt ? (
                            <span className="rounded-full bg-secondary px-2 py-0.5 text-caption text-subtle-foreground">{messages.copy21}</span>
                          ) : null}
                        </span>
                        {slip.memberNote &&
                          (status !== "pending_review" || String(slip._id) !== String(payment.activeSlipSubmissionId)) && (
                          <span className="basis-full text-caption text-subtle-foreground">{messages.copy22}{slip.memberNote}</span>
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
