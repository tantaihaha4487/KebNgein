import { memberPaymentsPaymentIdPageMessages as messages } from "@/i18n/messages/th/payments/app";
import { apiMemberPaymentsPaymentIdSlipRouteMessages as uploadMessages } from "@/i18n/messages/th/payments/api-member";
import { problemReportMessages } from "@/i18n/messages/th/common/problem-reports";

import Link from "next/link";
import { ExternalLinkIcon } from "lucide-react";
import { reportLink } from "@/components/problem-reports/report-display";
import { memberReportsPath } from "@/lib/problem-reports/contract";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { MoneyAmount } from "@/components/ui/money-amount";
import { PaymentStatusBadge } from "@/components/ui/status-badge";
import { SlipUploadForm } from "@/components/member/slip-upload-form";
import { ApplyCreditForm } from "@/components/member/apply-credit-form";
import { PaymentFlow } from "@/components/member/payment-detail/payment-flow";
import type { loadPaymentDetail } from "@/components/member/payment-detail/load-payment-detail";
import { formatDateTime } from "@/lib/format-date";

/** Shared by the payment page and the Payment Sheet; the sheet puts the title in its own header. */
export function PaymentDetailView({
  data,
  showTitle = false,
}: {
  data: Awaited<ReturnType<typeof loadPaymentDetail>>;
  showTitle?: boolean;
}) {
  const {
    payment, collection, slipHistory, activeSlip, settings, status, cancelled, canPay,
    isReplacingPendingSlip, slipReplacementLimitReached, creditAppliedSatang, carriedDebtSatang,
    balanceSatang, creditApplication, canApplyCredit, qrDataUrl, qrPath, openPaymentCount,
  } = data;
  const paymentId = String(payment._id);

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-2">
        {showTitle && <h1 className="font-heading text-h2 text-foreground wrap-anywhere">{collection.title}</h1>}
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
          <div className="flex flex-col">
            <p className="text-body-sm text-subtle-foreground">{messages.copy4}</p>
            <MoneyAmount satang={payment.netAmountDueSatang} className="text-h1 text-foreground" />
          </div>
          <div className="flex flex-col items-end gap-1">
            {!cancelled && (
              <PaymentStatusBadge status={status} dueDate={collection.dueDate} collectionStatus={collection.status} />
            )}
            <p className="text-body-sm text-subtle-foreground">{messages.copy8} {formatDateTime(collection.dueDate)}</p>
          </div>
        </div>
      </div>

      {cancelled && (
        <Alert role="status" className="border-destructive/30 bg-destructive/[0.06]">
          <AlertDescription className="text-destructive-hover">{messages.copy2}</AlertDescription>
        </Alert>
      )}

      {!cancelled && status === "pending_review" && (
        <Alert role="status" aria-live="polite">
          <AlertDescription>{slipReplacementLimitReached ? uploadMessages.reviewUploadLimit : messages.copy3}</AlertDescription>
        </Alert>
      )}

      {status === "rejected" && payment.rejectionReason && (
        <Alert variant="destructive">
          <AlertDescription>{messages.copy13}{payment.rejectionReason}</AlertDescription>
        </Alert>
      )}

      {/*
        Credit and carried debt are never shown as one signed figure — a member reading
        "-100.00" next to a combined label can't tell whether the app gave them money back or
        added last round's shortfall. Only what actually happened is rendered, and when either
        did, the breakdown starts open.
      */}
      <details open={creditAppliedSatang > 0 || carriedDebtSatang > 0} className="rounded-md border border-border px-4">
        <summary className="flex min-h-11 cursor-pointer items-center rounded-sm text-body-sm font-medium text-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring">
          {messages.detailsSummary}
        </summary>
        <div className="flex flex-col gap-3 pb-3 text-body-sm">
          {collection.reason && <p className="text-subtle-foreground wrap-anywhere">{collection.reason}</p>}
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
            <div className="flex min-w-0 flex-col gap-1">
              <dt className="text-subtle-foreground">{messages.copy5}</dt>
              <dd className="font-medium text-foreground"><MoneyAmount satang={payment.originalAmountSatang} /></dd>
            </div>
            {creditAppliedSatang > 0 && (
              <div className="flex min-w-0 flex-col gap-1">
                <dt className="text-subtle-foreground">{messages.copy6}</dt>
                <dd className="font-medium text-success-foreground"><MoneyAmount satang={-creditAppliedSatang} /></dd>
              </div>
            )}
            {carriedDebtSatang > 0 && (
              <div className="flex min-w-0 flex-col gap-1">
                <dt className="text-subtle-foreground">{messages.copy7}</dt>
                <dd className="font-medium text-destructive"><MoneyAmount satang={carriedDebtSatang} showPlus /></dd>
              </div>
            )}
          </dl>
        </div>
      </details>

      {status === "pending_review" && activeSlip && (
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
      )}

      {/* Above the QR deliberately: credit the member already holds is the first option. */}
      {canApplyCredit && (
        <section className="flex flex-col gap-3 rounded-md border border-border bg-card p-4">
          <div className="flex flex-col gap-1">
            <h2 className="font-heading text-h4 text-foreground">{messages.copy14}</h2>
            <p className="text-body-sm text-subtle-foreground">
              {creditApplication.fullyCovered ? messages.text : messages.text2}
            </p>
          </div>
          <ApplyCreditForm
            paymentId={paymentId}
            netAmountDueSatang={payment.netAmountDueSatang}
            balanceSatang={balanceSatang}
            creditAppliedSatang={creditApplication.creditAppliedSatang}
          />
        </section>
      )}

      {canPay && (
        <PaymentFlow
          transfer={{
            promptPayId: settings.promptPayId ?? null,
            promptPayRecipientName: settings.promptPayRecipientName ?? null,
            bankName: settings.bankName ?? null,
            bankAccountNumber: settings.bankAccountNumber ?? null,
            bankAccountName: settings.bankAccountName ?? null,
            amountSatang: payment.netAmountDueSatang,
            qrDataUrl,
            qrPath,
          }}
          slip={{
            paymentId,
            netAmountDueSatang: payment.netAmountDueSatang,
            isReplacement: status === "rejected",
            openPaymentCount,
          }}
        />
      )}

      {isReplacingPendingSlip && !slipReplacementLimitReached && (
        <details className="rounded-md border border-border bg-card p-4 open:space-y-4">
          <summary className="min-h-11 cursor-pointer rounded-sm py-2 text-body-sm font-medium text-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring">{messages.submit2}</summary>
          <p className="text-body-sm text-subtle-foreground">{messages.copy19}</p>
          <SlipUploadForm paymentId={paymentId} netAmountDueSatang={payment.netAmountDueSatang} isReplacement />
        </details>
      )}

      {slipHistory.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle>{messages.copy20}</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="flex flex-col gap-2">
                {slipHistory.map((slip) => (
                  <li key={String(slip._id)}>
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
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
      )}

      <Link className={reportLink} href={`${memberReportsPath}/new?paymentId=${paymentId}`}>
        {problemReportMessages.paymentShortcut}
      </Link>
    </div>
  );
}
