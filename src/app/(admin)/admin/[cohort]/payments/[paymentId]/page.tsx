import { adminAdminCohortPaymentsPaymentIdPageMessages as messages } from "@/i18n/messages/th/payments/app";
import { formatMessage } from "@/i18n/format-message";

import { requireCohortAdminPage } from "@/lib/auth/page-session";
import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import mongoose from "mongoose";
import Link from "next/link";
import { ExternalLinkIcon, InfoIcon, ShieldCheckIcon, TriangleAlertIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { PaymentStatusBadge } from "@/components/ui/status-badge";
import { MoneyAmount } from "@/components/ui/money-amount";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { EmptyState } from "@/components/ui/empty-state";
import { PaymentReviewActions } from "@/components/admin/payment-review-actions";
import { ManualResendButton } from "@/components/admin/manual-resend-button";
import { ReverifySlipButton } from "@/components/admin/reverify-slip-button";
import { AdminPage } from "@/components/admin-ui/admin-page";
import { AdminPageHeader } from "@/components/admin-ui/page-header";
import { DataPanel } from "@/components/admin-ui/data-panel";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel, SlipSubmissionModel, UserModel } from "@/lib/db/models";
import { getDisplayPaymentStatus } from "@/lib/billing/overdue";
import { compareSlipOcr, DUPLICATE_SLIP_TRANSACTION, REFERENCE_USED_WITH_OTHER_BANK, slipTransactionKey } from "@/lib/billing/slip-transaction";
import { findUsedSlipTransactionKeys, isReferenceUsedWithOtherBank, readSlipQrTransaction } from "@/lib/billing/slip-transaction-store";
import { getSettings } from "@/lib/settings/get-settings";
import { formatCohortLabel } from "@/lib/cohorts/label";
import { formatDateTime } from "@/lib/format-date";
import { cn } from "@/lib/utils";
import type { PaymentStatus } from "@/lib/constants";
import type {
  ActiveExternalSlipProvider,
  ExternalVerificationStatus,
  FieldMatchStatus,
} from "@/lib/slip-verification/types";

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
  const qrTransaction = activeSlip ? await readSlipQrTransaction(activeSlip) : null;
  const ocrReference = activeSlip?.ocrExtractedReferenceId?.trim() || null;
  const ocrComparison = qrTransaction ? compareSlipOcr(qrTransaction, ocrReference) : "unavailable";
  const transactionUsed = status === "pending_review" && qrTransaction
    ? (await findUsedSlipTransactionKeys([slipTransactionKey(qrTransaction)])).size > 0
    : false;
  const referenceUsedWithOtherBank = status === "pending_review" && qrTransaction && !transactionUsed
    ? await isReferenceUsedWithOtherBank(qrTransaction)
    : false;
  const transactionReview = payment.slipTransactionReview;
  const hasDuplicate = Boolean(payment.duplicateWarning?.imageHash || payment.duplicateWarning?.referenceId);
  const externalVerification = activeSlip?.externalVerification ?? null;
  const externalProviderEnabled = Boolean(
    settings.slipVerification?.provider && settings.slipVerification.provider !== "none",
  );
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
        crumbs={user.isSuperAdmin ? [{ href: "/admin", label: messages.label }] : undefined}
        title={collection.title}
        description={formatMessage(messages.description, { value: `${member?.name ?? "-"}`, value2: `${member?.studentId ?? "-"}` })}
        meta={<PaymentStatusBadge status={payment.status as PaymentStatus} dueDate={collection.dueDate} collectionStatus={collection.status} />}
      />

      <div className="grid min-w-0 gap-6 @4xl/page:grid-cols-[minmax(0,1.1fr)_minmax(22rem,0.9fr)] @4xl/page:items-start">
        <DataPanel
          title={messages.title}
          description={activeSlip ? messages.submitDescription + formatDateTime(activeSlip.createdAt) : undefined}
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
                  aria-label={messages.ariaLabel}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={"/api/slips/" + activeSlip._id + "/file"}
                    alt={messages.alt}
                    className="max-h-[65dvh] w-full rounded-md object-contain"
                  />
                </a>
                <a
                  href={"/api/slips/" + activeSlip._id + "/file"}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-11 items-center gap-2 self-start rounded-md px-2 text-body-sm text-accent underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring"
                >
                  <ExternalLinkIcon className="size-4" aria-hidden />{messages.copy}</a>
              </>
            ) : (
              <EmptyState title={messages.title2} description={messages.description2} />
            )}
          </div>
        </DataPanel>

        <DataPanel
          title={messages.title3}
          elevated
          className="min-w-0"
        >
          <div className="flex min-w-0 flex-col gap-3 px-4 pb-4 sm:px-6 sm:pb-6">
            {collection.status === "cancelled" && (
              <Alert role="status" className="border-destructive/30 bg-destructive/[0.06]">
                <AlertDescription className="text-destructive-hover">{messages.cancel}</AlertDescription>
              </Alert>
            )}

            {hasDuplicate && (
              <Alert variant="destructive">
                <AlertDescription className="flex items-start gap-2">
                  <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <span>{messages.copy2}{payment.duplicateWarning?.imageHash ? messages.text : ""}
                    {payment.duplicateWarning?.referenceId ? messages.text2 : ""}
                  </span>
                </AlertDescription>
              </Alert>
            )}

            <dl aria-label={messages.ariaLabel2} className="divide-y divide-border">
              <MoneyLadderRow label={messages.label2} satang={payment.netAmountDueSatang} emphasis />
              {payment.originalAmountSatang !== payment.netAmountDueSatang && (
                <MoneyLadderRow label={messages.label3} satang={payment.originalAmountSatang} />
              )}
              <MoneyLadderRow
                label={messages.label4}
                value={activeSlip ? <MoneyAmount satang={activeSlip.submittedPaidAmountSatang} /> : "—"}
              />
              <MoneyLadderRow
                label={<span>{messages.label5}<span className="text-caption font-normal text-subtle-foreground">{messages.label6}</span></span>}
                value={activeSlip?.ocrExtractedAmountSatang != null ? <MoneyAmount satang={activeSlip.ocrExtractedAmountSatang} /> : "—"}
              />
              {status === "paid" && (
                <MoneyLadderRow
                  label={messages.label7}
                  value={payment.paidAmountSatang > 0 ? <MoneyAmount satang={payment.paidAmountSatang} /> : "—"}
                  emphasis
                />
              )}
              {status !== "pending_review" && activeSlip && amountDifferenceSatang !== 0 && (
                <MoneyLadderRow
                  label={amountDifferenceSatang < 0 ? messages.label8 : messages.label9}
                  value={<MoneyAmount satang={Math.abs(amountDifferenceSatang)} />}
                  tone="warning"
                />
              )}
            </dl>

            {activeSlip ? (
              <>
              <section aria-labelledby="slip-transaction-heading" className="min-w-0 border-t border-border pt-3">
                <h3 id="slip-transaction-heading" className="font-heading text-body-sm font-semibold">{messages.copy3}</h3>
                {transactionUsed && (
                  <Alert variant="destructive" className="mt-2">
                    <AlertDescription>
                      {DUPLICATE_SLIP_TRANSACTION}{messages.copy4}</AlertDescription>
                  </Alert>
                )}
                {referenceUsedWithOtherBank && (
                  <Alert className="mt-2">
                    <AlertDescription>{REFERENCE_USED_WITH_OTHER_BANK}</AlertDescription>
                  </Alert>
                )}
                {status === "paid" && transactionReview?.source === "admin" ? (
                  <dl className="mt-2 grid gap-2 @2xl/page:grid-cols-2">
                    <ReviewFact label={messages.label10} value={transactionReview.bankCode} />
                    <ReviewFact label={messages.label11} value={transactionReview.referenceId} />
                  </dl>
                ) : qrTransaction ? (
                  <>
                    <dl className="mt-2 grid gap-2 @2xl/page:grid-cols-2">
                      <ReviewFact label={messages.label10} value={qrTransaction.bankCode} />
                      <ReviewFact label={ocrComparison === "match" ? messages.label12 : messages.label13} value={qrTransaction.referenceId} />
                      {ocrComparison === "mismatch" && <ReviewFact label={messages.label14} value={ocrReference} />}
                    </dl>
                    {ocrComparison === "mismatch" && <p className="mt-2 text-caption text-warning-foreground">{messages.copy5}</p>}
                  </>
                ) : (
                  <>
                    <p className="mt-1 text-caption text-subtle-foreground">
                      {transactionReview?.source === "without_reference"
                        ? messages.text3
                        : status === "paid" ? messages.empty : messages.text4}
                    </p>
                    {transactionReview?.reason && <p className="mt-1 break-words text-body-sm">{transactionReview.reason}</p>}
                    {ocrReference && <dl className="mt-2"><ReviewFact label={messages.label14} value={ocrReference} /></dl>}
                  </>
                )}
              </section>
              <section aria-labelledby="slip-facts-heading" className="min-w-0 border-t border-border pt-3">
                <div className="flex items-start gap-2">
                  <InfoIcon className="mt-0.5 size-4 shrink-0 text-subtle-foreground" aria-hidden />
                  <div className="min-w-0">
                    <h3 id="slip-facts-heading" className="font-heading text-body-sm font-semibold">{messages.copy6}</h3>
                    <p className="text-caption text-subtle-foreground">{messages.copy7}</p>
                  </div>
                </div>
                <dl className="mt-2 grid min-w-0 grid-cols-1 gap-x-4 gap-y-2 @2xl/page:grid-cols-2">
                  <ReviewFact label={messages.label15} value={activeSlip.ocrExtractedReceiverText ?? "—"} className="@2xl/page:col-span-2" />
                  <ReviewFact label={messages.label16} value={activeSlip.ocrExtractedDateTime ? formatDateTime(activeSlip.ocrExtractedDateTime) : "—"} />
                  <ReviewFact label={messages.label17} value={activeSlip.memberNote || "—"} className="@2xl/page:col-span-2" />
                </dl>
              </section>
              {(externalVerification || externalProviderEnabled) && (
                <section aria-labelledby="slip-external-verification-heading" className="min-w-0 border-t border-border pt-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-start gap-2">
                      <ShieldCheckIcon className="mt-0.5 size-4 shrink-0 text-subtle-foreground" aria-hidden />
                      <div className="min-w-0">
                        <h3 id="slip-external-verification-heading" className="font-heading text-body-sm font-semibold">
                          {messages.extHeading}
                        </h3>
                        <p className="text-caption text-subtle-foreground">{messages.extDescription}</p>
                      </div>
                    </div>
                    {externalProviderEnabled && collection.status !== "cancelled" && (
                      <ReverifySlipButton cohortCode={cohortCode} paymentId={String(payment._id)} />
                    )}
                  </div>

                  {externalVerification ? (
                    <div className="mt-3 flex flex-col gap-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <ExternalStatusBadge status={externalVerification.status as ExternalVerificationStatus} />
                        <span className="text-caption text-subtle-foreground">
                          {messages.extProviderLabel}: {formatExternalProvider(externalVerification.provider as ActiveExternalSlipProvider)}
                          {" · "}
                          {messages.extCheckedAtLabel} {formatDateTime(externalVerification.checkedAt)}
                        </span>
                      </div>

                      {externalVerification.errorMessage && (
                        <Alert className="border-warning/30 bg-warning/[0.06]">
                          <AlertDescription className="text-body-sm text-warning-foreground">
                            {messages.extErrorLabel}: {externalVerification.errorMessage}
                          </AlertDescription>
                        </Alert>
                      )}

                      <dl className="grid min-w-0 grid-cols-1 gap-x-4 gap-y-2 @2xl/page:grid-cols-2">
                        <ReviewFact
                          label={messages.extAmountLabel}
                          value={
                            <span className="inline-flex flex-wrap items-center gap-2">
                              <span>
                                {externalVerification.verifiedAmountSatang != null ? (
                                  <MoneyAmount satang={externalVerification.verifiedAmountSatang} />
                                ) : (
                                  "—"
                                )}
                              </span>
                              <FieldMatchBadge match={externalVerification.amountMatch as FieldMatchStatus} />
                            </span>
                          }
                        />
                        <ReviewFact
                          label={messages.extReceiverLabel}
                          value={
                            <span className="inline-flex flex-wrap items-center gap-2">
                              <span>
                                {[externalVerification.receiverName, externalVerification.receiverAccount]
                                  .filter(Boolean)
                                  .join(" · ") || "—"}
                              </span>
                              <FieldMatchBadge match={externalVerification.receiverMatch as FieldMatchStatus} />
                            </span>
                          }
                        />
                        <ReviewFact label={messages.extSenderLabel} value={externalVerification.senderName || "—"} />
                        <ReviewFact label={messages.extTransRefLabel} value={externalVerification.transRef || "—"} />
                        <ReviewFact
                          label={messages.extTransTimeLabel}
                          value={
                            externalVerification.transDateTime
                              ? formatDateTime(externalVerification.transDateTime)
                              : "—"
                          }
                        />
                      </dl>
                    </div>
                  ) : (
                    <p className="mt-2 text-caption text-subtle-foreground">{messages.extNotCheckedYet}</p>
                  )}
                </section>
              )}
              </>
            ) : (
              <EmptyState title={messages.emptyTitle} />
            )}

            {collection.status !== "cancelled" && (
              <section aria-labelledby="payment-decision-heading" className="min-w-0 border-t border-border pt-3">
                <h3 id="payment-decision-heading" className="sr-only">{messages.copy8}</h3>
                {status === "pending_review" && activeSlip && (
                  <PaymentReviewActions
                    key={String(activeSlip._id)}
                    slipSubmissionId={String(activeSlip._id)}
                    paymentId={String(payment._id)}
                    cohortCode={cohortCode}
                    netAmountDueSatang={payment.netAmountDueSatang}
                    suggestedPaidAmountSatang={activeSlip.submittedPaidAmountSatang}
                    transactionUsed={transactionUsed}
                    referenceUsedWithOtherBank={referenceUsedWithOtherBank}
                    needsManualSlipReview={!qrTransaction}
                    ocrReference={ocrReference}
                  />
                )}
                {status === "rejected" && payment.rejectionReason && (
                  <Alert variant="destructive">
                    <AlertDescription>{messages.copy9}{payment.rejectionReason}</AlertDescription>
                  </Alert>
                )}
                {(status === "paid" || status === "rejected") && (
                  <p className="text-body-sm text-subtle-foreground">{messages.copy10}{reviewer?.name ?? "-"}{messages.copy11}{payment.reviewedAt ? formatDateTime(payment.reviewedAt) : "-"}
                    {payment.adminReviewNote ? messages.text5 + payment.adminReviewNote : ""}
                  </p>
                )}
                {status !== "pending_review" && status !== "paid" && status !== "rejected" && (
                  <p className="text-body-sm text-subtle-foreground">{messages.copy12}</p>
                )}
                {status === "pending_review" && !activeSlip && (
                  <p className="text-body-sm text-subtle-foreground">{messages.notFound}</p>
                )}
              </section>
            )}

            {activeSlip && (
              <details className="border-t border-border pt-2">
                <summary className="min-h-11 cursor-pointer py-2 text-body-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring">{messages.copy13}</summary>
                <p className="break-words whitespace-pre-wrap pb-2 text-body-sm text-subtle-foreground">
                  {activeSlip.ocrRawText ? activeSlip.ocrRawText.slice(0, 300) : messages.empty2}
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
        <DataPanel title={messages.title4} count={slipHistory.length}>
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

function formatExternalProvider(provider: ActiveExternalSlipProvider): string {
  switch (provider) {
    case "slipok":
      return messages.extProviderSlipOk;
    case "easyslip":
      return messages.extProviderEasySlip;
    case "thunder":
      return messages.extProviderThunder;
    case "custom":
      return messages.extProviderCustom;
  }
}

function ExternalStatusBadge({ status }: { status: ExternalVerificationStatus }) {
  switch (status) {
    case "pending":
      return <Badge variant="info">{messages.extStatusPending}</Badge>;
    case "verified_match":
      return <Badge variant="success">{messages.extStatusVerifiedMatch}</Badge>;
    case "verified_inconclusive":
      return <Badge variant="warning">{messages.extStatusVerifiedInconclusive}</Badge>;
    case "verified_mismatch":
      return <Badge variant="destructive">{messages.extStatusVerifiedMismatch}</Badge>;
    case "qr_unreadable":
      return <Badge variant="warning">{messages.extStatusQrUnreadable}</Badge>;
    case "timeout":
      return <Badge variant="warning">{messages.extStatusTimeout}</Badge>;
    case "quota_exceeded":
      return <Badge variant="warning">{messages.extStatusQuotaExceeded}</Badge>;
    case "not_found":
      return <Badge variant="destructive">{messages.extStatusNotFound}</Badge>;
    case "api_error":
    default:
      return <Badge variant="warning">{messages.extStatusApiError}</Badge>;
  }
}

function FieldMatchBadge({ match }: { match: FieldMatchStatus }) {
  switch (match) {
    case "match":
      return <Badge variant="success">{messages.extMatchBadge}</Badge>;
    case "mismatch":
      return <Badge variant="destructive">{messages.extMismatchBadge}</Badge>;
    case "unavailable":
    default:
      return <Badge variant="outline">{messages.extUnavailableBadge}</Badge>;
  }
}
