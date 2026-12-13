import { memberDashboardPageMessages as messages } from "@/i18n/messages/th/member/app";
import { formatMessage } from "@/i18n/format-message";

import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeftIcon, CheckCircle2Icon, ChevronRightIcon, HistoryIcon, InfoIcon, InboxIcon, WalletIcon } from "lucide-react";
import { requireActiveMemberPage } from "@/lib/auth/page-session";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { MoneyAmount } from "@/components/ui/money-amount";
import { CollectionStatusBadge, PaymentStatusBadge } from "@/components/ui/status-badge";
import { FadeIn } from "@/components/motion/fade-in";
import { StaggerItem, StaggerList } from "@/components/motion/stagger";
import { Pressable } from "@/components/motion/pressable";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, MemberBalanceLedgerModel, PaymentModel, SlipSubmissionModel, UserModel } from "@/lib/db/models";
import { splitBalanceApplied } from "@/lib/billing/balance-breakdown";
import { isOverdue } from "@/lib/billing/overdue";
import { formatDateTime } from "@/lib/format-date";
import { formatBahtWithUnit } from "@/lib/validation/amount";
import { getCohortById } from "@/lib/cohorts";
import { CohortBadge } from "@/components/cohort/cohort-badge";
import { getSettings } from "@/lib/settings/get-settings";
import { LinkPendingIcon } from "@/components/member/link-pending-icon";
import { cn } from "@/lib/utils";
import type { BalanceSourceType, CollectionStatus, PaymentStatus } from "@/lib/constants";

const SOURCE_TYPE_LABELS: Record<BalanceSourceType, string> = {
  overpayment: messages.overpayment,
  underpayment: messages.underpayment,
  credit_applied: messages.creditApplied,
  collection_cancelled: messages.collectionCancelled,
  admin_adjustment: messages.adminAdjustment,
};

export default async function MemberDashboardPage() {
  const user = await requireActiveMemberPage();
  if (!user.groupId) notFound();

  await dbConnect();
  const [dbUser, payments, balanceHistory, cohort, settings] = await Promise.all([
    UserModel.findById(user.id, { balanceSatang: 1 }).lean(),
    PaymentModel.find({ groupId: user.groupId, userId: user.id }).lean(),
    MemberBalanceLedgerModel.find({ groupId: user.groupId, userId: user.id }).sort({ createdAt: -1 }).lean(),
    getCohortById(user.groupId),
    getSettings(),
  ]);
  if (!cohort) notFound();
  const balanceSatang = dbUser?.balanceSatang ?? 0;

  const collections = await CollectionModel.find(
    { _id: { $in: payments.map((p) => p.collectionId) }, groupId: user.groupId },
    { title: 1, reason: 1, dueDate: 1, status: 1 }
  ).lean();
  const collectionById = new Map(collections.map((c) => [String(c._id), c]));

  const rows = payments
    .map((payment) => {
      const collection = collectionById.get(String(payment.collectionId));
      const dueDate = collection?.dueDate ?? payment.createdAt;
      const status = payment.status as PaymentStatus;
      return {
        id: String(payment._id),
        title: collection?.title ?? "-",
        dueDate,
        status,
        collectionStatus: (collection?.status ?? "active") as CollectionStatus,
        netAmountDueSatang: payment.netAmountDueSatang,
        reason: collection?.reason ?? "",
        rejectionReason: payment.rejectionReason ?? "",
        activeSlipId: payment.activeSlipSubmissionId ? String(payment.activeSlipSubmissionId) : null,
        ...splitBalanceApplied(payment.balanceAppliedSatang),
      };
    })
    .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime());

  // Rejected slips first: they need the member again. Each group stays in due-date order.
  const actionable = rows
    .filter((r) => r.collectionStatus !== "cancelled" && (r.status === "unpaid" || r.status === "rejected"))
    .sort((a, b) => Number(b.status === "rejected") - Number(a.status === "rejected"));
  // Each payment's net amount already includes the credit/debt snapshot taken when that
  // collection was created. A balance still on the user belongs to a later collection.
  const totalOwedSatang = actionable.reduce((sum, r) => sum + r.netAmountDueSatang, 0);
  const overdueCount = actionable.filter((r) => isOverdue(r.status, r.dueDate)).length;
  const pendingReview = rows.filter((r) => r.collectionStatus !== "cancelled" && r.status === "pending_review");
  const cancelledRows = rows.filter((r) => r.collectionStatus === "cancelled");
  const paidHistory = rows
    .filter((r) => r.collectionStatus !== "cancelled" && (r.status === "paid" || r.status === "paid_by_credit"))
    .sort((a, b) => b.dueDate.getTime() - a.dueDate.getTime());
  const pendingSlips = await SlipSubmissionModel.find(
    { _id: { $in: pendingReview.flatMap((r) => r.activeSlipId ?? []) }, groupId: user.groupId, userId: user.id },
    { submittedPaidAmountSatang: 1, createdAt: 1 }
  ).lean();
  const pendingSlipById = new Map(pendingSlips.map((slip) => [String(slip._id), slip]));
  const renderBalanceHistory = (entries: typeof balanceHistory) => (
    <StaggerList className="gap-2">
      {entries.map((entry) => {
        const delta = entry.amountDeltaSatang;
        return (
          <StaggerItem key={String(entry._id)}>
            <div className="flex items-center justify-between gap-3 rounded-md border border-border px-4 py-3">
              <span className="flex flex-col gap-0.5">
                <span className="text-body-sm font-medium text-foreground">
                  {SOURCE_TYPE_LABELS[entry.sourceType as BalanceSourceType]}
                </span>
                <span className="text-caption text-subtle-foreground">
                  {formatDateTime(entry.createdAt)}
                </span>
              </span>
              <MoneyAmount
                satang={delta}
                showPlus
                className={cn(
                  "text-body-sm font-medium",
                  delta < 0 ? "text-destructive" : "text-success-foreground"
                )}
              />
            </div>
          </StaggerItem>
        );
      })}
    </StaggerList>
  );

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-6 tabular-nums">
      <FadeIn>
        {(user.isSuperAdmin || user.isGroupAdmin) && (
          <Link
            href={user.isSuperAdmin ? "/admin" : `/admin/${cohort.cohortCode}`}
            className={buttonVariants({
              variant: "ghost",
              size: "sm",
              className: "-ml-2 mb-1.5 min-h-11 w-fit px-2 font-semibold text-primary hover:text-primary",
            })}
          >
            <ArrowLeftIcon aria-hidden />
            {messages.backToAdmin}
          </Link>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-heading text-h2 text-foreground">{messages.copy}</h1>
          <div role="region" aria-label={messages.ariaLabel}>
            <CohortBadge cohort={cohort} currentAcademicYear={settings.currentAcademicYear} />
          </div>
        </div>
      </FadeIn>

      <FadeIn delay={0.05}>
        <Card variant="elevated" className="gap-3 py-4">
          <CardContent className="flex flex-col gap-3 px-4 sm:px-6">
            {actionable.length > 0 ? (
              <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
                <div className="flex flex-col gap-1">
                  <p className="text-body-sm font-medium text-foreground">{messages.copy8}</p>
                  <p className="text-caption text-subtle-foreground">
                    {formatMessage(messages.text2, { length: `${actionable.length}`, value2: `${overdueCount > 0 ? formatMessage(messages.text, { overdueCount: `${overdueCount}` }) : ""}` })}
                  </p>
                </div>
                <MoneyAmount satang={totalOwedSatang} className="text-h1 text-foreground" />
              </div>
            ) : (
              <p className="flex items-center gap-2 font-heading text-h4 text-foreground">
                <CheckCircle2Icon className="size-5 text-success-foreground" aria-hidden />
                {messages.empty}
              </p>
            )}
            {balanceSatang !== 0 && (
              <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
                <p className="text-body-sm text-foreground">{balanceSatang < 0 ? messages.text3 : messages.text4}</p>
                <MoneyAmount
                  satang={Math.abs(balanceSatang)}
                  className={cn("text-body-sm font-medium", balanceSatang < 0 ? "text-destructive" : "text-success-foreground")}
                />
              </div>
            )}
          </CardContent>
        </Card>
      </FadeIn>

      {actionable.length > 0 && (
        <FadeIn delay={0.1}>
          <section className="flex flex-col gap-3" aria-labelledby="actionable-payments-heading">
            <h2 id="actionable-payments-heading" className="font-heading text-h3 text-foreground">{messages.copy10}</h2>
            {actionable.length >= 2 && (
              <p className="flex items-start gap-2 rounded-md bg-secondary px-3 py-2 text-body-sm text-foreground">
                <InfoIcon className="mt-0.5 size-4 shrink-0" aria-hidden />{messages.oneSlip}
              </p>
            )}
            <StaggerList className="gap-3">
              {actionable.map((row, index) => (
                <StaggerItem key={row.id}>
                  <DueCard row={row} creditSatang={index === 0 ? balanceSatang : 0} />
                </StaggerItem>
              ))}
            </StaggerList>
          </section>
        </FadeIn>
      )}

      {pendingReview.length > 0 && (
        <FadeIn delay={0.15}>
          <section className="flex flex-col gap-3" aria-labelledby="pending-review-heading">
            <div className="flex flex-col gap-1">
              <h2 id="pending-review-heading" className="font-heading text-h3 text-foreground">{messages.pending}</h2>
              <p className="text-body-sm text-subtle-foreground">{messages.copy11}</p>
            </div>
            <StaggerList className="gap-2">
              {pendingReview.map((row) => {
                const slip = row.activeSlipId ? pendingSlipById.get(row.activeSlipId) : undefined;
                return (
                  <StaggerItem key={row.id}>
                    <PaymentRow
                      row={row}
                      meta={slip ? formatMessage(messages.submitted, {
                        amount: formatBahtWithUnit(slip.submittedPaidAmountSatang),
                        date: formatDateTime(slip.createdAt),
                      }) : undefined}
                    />
                  </StaggerItem>
                );
              })}
            </StaggerList>
          </section>
        </FadeIn>
      )}

      {rows.length === 0 && <EmptyState icon={InboxIcon} title={messages.title} className="py-4" />}

      <FadeIn delay={0.2}>
        <section className="flex flex-col gap-3" aria-labelledby="paid-history-heading">
          <h2 id="paid-history-heading" className="font-heading text-h3 text-foreground">{messages.copy12}</h2>
          {paidHistory.length === 0 ? (
            <EmptyState icon={HistoryIcon} title={messages.title2} className="py-6" />
          ) : (
            <div className="flex flex-col gap-2">
              <StaggerList className="gap-2">
                {paidHistory.slice(0, 3).map((row) => (
                  <StaggerItem key={row.id}>
                    <PaymentRow row={row} />
                  </StaggerItem>
                ))}
              </StaggerList>
              {paidHistory.length > 3 && (
                <details className="group flex flex-col gap-2">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-md border border-border bg-secondary/40 px-4 py-2 text-body-sm font-medium text-primary outline-none focus-visible:ring-3 focus-visible:ring-ring">
                    <span>{messages.view2}</span>
                    <span className="text-caption text-subtle-foreground">{paidHistory.length}{messages.entry}</span>
                  </summary>
                  <StaggerList className="gap-2">
                    {paidHistory.slice(3).map((row) => (
                      <StaggerItem key={row.id}>
                        <PaymentRow row={row} />
                      </StaggerItem>
                    ))}
                  </StaggerList>
                </details>
              )}
            </div>
          )}
        </section>
      </FadeIn>

      {balanceHistory.length > 0 && (
        <FadeIn delay={0.25}>
          <details data-balance-history className="group overflow-hidden rounded-lg border border-border bg-card">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 outline-none focus-visible:ring-3 focus-visible:ring-ring">
              <span className="text-body-sm font-medium text-foreground">{messages.copy13}</span>
              <span className="flex items-center gap-2 text-caption text-subtle-foreground">
                <WalletIcon className="size-4" aria-hidden />
                {balanceHistory.length}{messages.entry}<ChevronRightIcon className="size-4 transition-transform group-open:rotate-90" aria-hidden />
              </span>
            </summary>
            <div className="flex flex-col gap-3 border-t border-border px-4 py-4">
              {renderBalanceHistory(balanceHistory)}
            </div>
          </details>
        </FadeIn>
      )}

      {cancelledRows.length > 0 && (
        <FadeIn delay={0.45}>
          <details data-cancelled-collections className="group overflow-hidden rounded-lg border border-border bg-card">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 outline-none focus-visible:ring-3 focus-visible:ring-ring">
              <span className="text-body-sm font-medium text-foreground">{messages.copy14}</span>
              <span className="flex items-center gap-2 text-caption text-subtle-foreground">
                {cancelledRows.length}{messages.entry}<ChevronRightIcon className="size-4 transition-transform group-open:rotate-90" aria-hidden />
              </span>
            </summary>
            <div className="flex flex-col gap-3 border-t border-border px-4 py-4">
              <p className="text-body-sm text-subtle-foreground">{messages.copy15}</p>
              <StaggerList className="gap-2">
                {cancelledRows.map((row) => (
                  <StaggerItem key={row.id}><PaymentRow row={row} /></StaggerItem>
                ))}
              </StaggerList>
            </div>
          </details>
        </FadeIn>
      )}

    </main>
  );
}

type Row = {
  id: string;
  title: string;
  reason: string;
  rejectionReason: string;
  dueDate: Date;
  status: PaymentStatus;
  collectionStatus: CollectionStatus;
  netAmountDueSatang: number;
  creditAppliedSatang: number;
  carriedDebtSatang: number;
};

/** An open payment. The whole card is the link; the button shape names what tapping does. */
function DueCard({ row, creditSatang }: { row: Row; creditSatang: number }) {
  const overdue = isOverdue(row.status, row.dueDate);

  return (
    <Pressable>
      <Link
        href={`/payments/${row.id}`}
        className="flex w-full flex-col gap-3 rounded-md border border-border bg-card p-4 outline-none transition-colors hover:border-primary focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring"
      >
        <span className="flex items-start justify-between gap-3">
          <span className="flex min-w-0 flex-col items-start gap-1">
            <PaymentStatusBadge status={row.status} dueDate={row.dueDate} />
            <span className="line-clamp-2 w-full break-words text-h4 font-semibold text-foreground">{row.title}</span>
            {row.reason && <span className="line-clamp-1 w-full break-words text-body-sm text-subtle-foreground">{row.reason}</span>}
          </span>
          <MoneyAmount satang={row.netAmountDueSatang} className="shrink-0 text-h3 text-foreground" />
        </span>
        <span className="flex flex-wrap gap-x-3 gap-y-1 text-caption text-subtle-foreground">
          <span className={cn(overdue && "font-semibold text-destructive")}>
            {formatMessage(messages.text7, { dueDate: formatDateTime(row.dueDate) })}
          </span>
          {row.creditAppliedSatang > 0 && <span>{messages.creditNote}<MoneyAmount satang={row.creditAppliedSatang} /></span>}
          {row.carriedDebtSatang > 0 && <span>{messages.debtNote}<MoneyAmount satang={row.carriedDebtSatang} /></span>}
        </span>
        {row.status === "rejected" && row.rejectionReason && (
          <span className="rounded-md bg-destructive/[0.06] px-3 py-2 text-body-sm break-words text-destructive-hover">
            {messages.rejectionReason}{row.rejectionReason}
          </span>
        )}
        {creditSatang > 0 && (
          <span className="text-body-sm text-success-foreground">
            {messages.creditHintPrefix}<MoneyAmount satang={creditSatang} />{messages.creditHintSuffix}
          </span>
        )}
        <span className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md bg-primary px-4 text-body-sm font-semibold text-primary-foreground">
          {row.status === "rejected" ? messages.submit : messages.text8}
          <LinkPendingIcon />
        </span>
      </Link>
    </Pressable>
  );
}

function PaymentRow({ row, meta }: { row: Row; meta?: string }) {
  return (
    <Pressable>
      <Link
        href={`/payments/${row.id}`}
        className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-md border border-border bg-card px-4 py-3 transition-colors outline-none hover:border-primary hover:shadow-sm focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring"
      >
        <span className="flex min-w-0 flex-col items-start gap-1 text-left">
          <span className="line-clamp-2 w-full min-w-0 whitespace-normal break-words text-body-sm font-medium text-foreground">{row.title}</span>
          <span className="text-caption text-subtle-foreground">
            {meta ?? (row.collectionStatus === "cancelled" ? messages.text6 : formatMessage(messages.text7, { dueDate: formatDateTime(row.dueDate) }))}
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          <MoneyAmount satang={row.netAmountDueSatang} className="text-body-sm font-medium text-foreground" />
          {row.collectionStatus === "cancelled"
            ? <CollectionStatusBadge status="cancelled" />
            : <PaymentStatusBadge status={row.status} dueDate={row.dueDate} />}
          <span className="inline-flex items-center gap-1 text-caption font-semibold text-accent">
            {row.collectionStatus === "cancelled" ? messages.view3 : messages.view4}
            <LinkPendingIcon />
          </span>
        </span>
      </Link>
    </Pressable>
  );
}
