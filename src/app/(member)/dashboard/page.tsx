import { memberDashboardPageMessages as messages } from "@/i18n/messages/th/member/app";
import { formatMessage } from "@/i18n/format-message";

import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRightIcon, HistoryIcon, InboxIcon, LandmarkIcon, WalletIcon } from "lucide-react";
import { requireActiveMemberPage } from "@/lib/auth/page-session";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { MoneyAmount } from "@/components/ui/money-amount";
import { CollectionStatusBadge, PaymentStatusBadge } from "@/components/ui/status-badge";
import { FadeIn } from "@/components/motion/fade-in";
import { StaggerItem, StaggerList } from "@/components/motion/stagger";
import { Pressable } from "@/components/motion/pressable";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, MemberBalanceLedgerModel, PaymentModel, UserModel } from "@/lib/db/models";
import { isOverdue } from "@/lib/billing/overdue";
import { formatDateTime } from "@/lib/format-date";
import { getTreasurySummary } from "@/lib/treasury/summary";
import { getCohortById } from "@/lib/cohorts";
import { CohortBadge } from "@/components/cohort/cohort-badge";
import { getSettings } from "@/lib/settings/get-settings";
import { formatMemberFundLabel } from "@/components/member/fund-label";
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
  const [dbUser, payments, balanceHistory, treasurySummary, cohort, settings] = await Promise.all([
    UserModel.findById(user.id, { balanceSatang: 1 }).lean(),
    PaymentModel.find({ groupId: user.groupId, userId: user.id }).lean(),
    MemberBalanceLedgerModel.find({ groupId: user.groupId, userId: user.id }).sort({ createdAt: -1 }).lean(),
    getTreasurySummary(user.groupId),
    getCohortById(user.groupId),
    getSettings(),
  ]);
  if (!cohort) notFound();
  const balanceSatang = dbUser?.balanceSatang ?? 0;

  const collections = await CollectionModel.find(
    { _id: { $in: payments.map((p) => p.collectionId) }, groupId: user.groupId },
    { title: 1, dueDate: 1, status: 1 }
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
      };
    })
    .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime());

  const actionable = rows.filter((r) => r.collectionStatus !== "cancelled" && (r.status === "unpaid" || r.status === "rejected"));
  // Each payment's net amount already includes the credit/debt snapshot taken when that
  // collection was created. A balance still on the user belongs to a later collection.
  const totalOwedSatang = actionable.reduce((sum, r) => sum + r.netAmountDueSatang, 0);
  const newIncomeSatang = treasurySummary.collectedSatang + treasurySummary.manualIncomeSatang;
  const overdueCount = actionable.filter((r) => isOverdue(r.status, r.dueDate)).length;
  const pendingReview = rows.filter((r) => r.collectionStatus !== "cancelled" && r.status === "pending_review");
  const cancelledRows = rows.filter((r) => r.collectionStatus === "cancelled");
  const paidHistory = rows
    .filter((r) => r.collectionStatus !== "cancelled" && (r.status === "paid" || r.status === "paid_by_credit"))
    .sort((a, b) => b.dueDate.getTime() - a.dueDate.getTime());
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
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-8">
      <FadeIn>
        <div className="flex flex-col items-start gap-3">
          <h1 className="font-heading text-h2 text-foreground">{messages.copy}</h1>
          <div role="region" aria-label={messages.ariaLabel}>
            <CohortBadge cohort={cohort} currentAcademicYear={settings.currentAcademicYear} />
          </div>
        </div>
      </FadeIn>

      <FadeIn delay={0.2}>
        <Card variant="elevated" className="gap-3 border-primary/20" aria-labelledby="member-fund-heading">
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-primary-soft text-primary-soft-foreground">
                <LandmarkIcon className="size-5" aria-hidden />
              </span>
              <CardTitle id="member-fund-heading" className="text-h4 sm:text-h3">
                {formatMemberFundLabel()} <span className="whitespace-nowrap text-subtle-foreground">{messages.copy2}{cohort.cohortCode}</span>
              </CardTitle>
            </div>
            <Link
              href="/balance"
              className="inline-flex min-h-11 w-full shrink-0 items-center justify-center gap-1 rounded-md bg-primary px-3 sm:w-auto text-caption font-medium text-primary-foreground outline-none transition-colors hover:bg-primary-hover focus-visible:ring-3 focus-visible:ring-ring sm:px-4 sm:text-body-sm"
            >{messages.view}<ChevronRightIcon className="size-4" aria-hidden />
            </Link>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 px-4 pb-4 sm:px-6 sm:pb-5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t border-border pt-3">
              <span className="text-caption font-medium text-subtle-foreground">{messages.copy3}</span>
              <MoneyAmount
                satang={treasurySummary.centralBalanceSatang}
                className={cn(
                  "text-h2 sm:text-h1",
                  treasurySummary.centralBalanceSatang < 0 ? "text-destructive" : "text-foreground"
                )}
              />
            </div>
            <dl className="grid grid-cols-3 gap-2 border-t border-border pt-3 sm:gap-4">
              <div className="flex min-w-0 flex-col gap-1">
                <dt className="text-caption text-subtle-foreground">{messages.copy4}</dt>
                <dd><MoneyAmount satang={treasurySummary.openingBalanceSatang} className="text-caption font-medium sm:text-body-sm" /></dd>
              </div>
              <div className="flex min-w-0 flex-col gap-1">
                <dt className="text-caption text-subtle-foreground">{messages.copy5}</dt>
                <dd><MoneyAmount satang={newIncomeSatang} className="text-caption font-medium sm:text-body-sm" /></dd>
              </div>
              <div className="flex min-w-0 flex-col gap-1">
                <dt className="text-caption text-subtle-foreground">{messages.copy6}</dt>
                <dd><MoneyAmount satang={treasurySummary.totalExpenseSatang} className="text-caption font-medium sm:text-body-sm" /></dd>
              </div>
            </dl>
          </CardContent>
        </Card>
      </FadeIn>

      <FadeIn delay={0.25}>
        <Card>
          <CardHeader>
            <CardTitle>{messages.copy7}</CardTitle>
          </CardHeader>
          <CardContent className="divide-y divide-border">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3 first:pt-0">
              <div className="flex min-w-0 flex-col gap-1">
                <p className="text-body-sm font-medium text-foreground">{messages.copy8}</p>
                <p className="text-caption text-subtle-foreground">
                  {actionable.length > 0
                    ? formatMessage(messages.text2, { length: `${actionable.length}`, value2: `${overdueCount > 0 ? formatMessage(messages.text, { overdueCount: `${overdueCount}` }) : ""}` })
                    : messages.empty}
                </p>
              </div>
              <MoneyAmount satang={totalOwedSatang} className="text-body-sm font-medium text-foreground sm:text-h4" />
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3">
              <p className="text-body-sm font-medium text-foreground">
                {balanceSatang < 0
                  ? messages.text3
                  : balanceSatang > 0
                    ? messages.text4
                    : messages.text5}
              </p>
              <MoneyAmount
                satang={Math.abs(balanceSatang)}
                className={cn(
                  "text-body-sm font-medium sm:text-h4",
                  balanceSatang < 0 ? "text-destructive" : balanceSatang > 0 ? "text-success-foreground" : "text-foreground"
                )}
              />
            </div>
          </CardContent>
        </Card>
      </FadeIn>

      <FadeIn delay={0.3}>
        <Card>
          <CardHeader>
            <CardTitle>{messages.copy9}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {actionable.length > 0 && (
              <section className="flex flex-col gap-3" aria-labelledby="actionable-payments-heading">
                <h3 id="actionable-payments-heading" className="font-heading text-h4 text-foreground">{messages.copy10}</h3>
                <StaggerList className="gap-2">
                  {actionable.map((row) => (
                    <StaggerItem key={row.id}><PaymentRow row={row} /></StaggerItem>
                  ))}
                </StaggerList>
              </section>
            )}
            {pendingReview.length > 0 && (
              <section
                className={cn("flex flex-col gap-3", actionable.length > 0 && "border-t border-border pt-4")}
                aria-labelledby="pending-review-heading"
              >
                <div className="flex flex-col gap-1">
                  <h3 id="pending-review-heading" className="font-heading text-h4 text-foreground">{messages.pending}</h3>
                  <p className="text-body-sm text-subtle-foreground">{messages.copy11}</p>
                </div>
                <StaggerList className="gap-2">
                  {pendingReview.map((row) => (
                    <StaggerItem key={row.id}><PaymentRow row={row} /></StaggerItem>
                  ))}
                </StaggerList>
              </section>
            )}
            {actionable.length === 0 && pendingReview.length === 0 && (
              <EmptyState
                icon={InboxIcon}
                title={rows.length === 0 ? messages.title : messages.emptyTitle}
                className="py-4"
              />
            )}
          </CardContent>
        </Card>
      </FadeIn>

      <FadeIn delay={0.35}>
        <Card>
          <CardHeader>
            <CardTitle>{messages.copy12}</CardTitle>
          </CardHeader>
          <CardContent>
            {paidHistory.length === 0 ? (
              <EmptyState
                icon={HistoryIcon}
                title={messages.title2}
                className="py-6"
              />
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
          </CardContent>
        </Card>
      </FadeIn>

      <FadeIn delay={0.4}>
        <details data-balance-history className="group overflow-hidden rounded-lg border border-border bg-card">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 outline-none focus-visible:ring-3 focus-visible:ring-ring">
            <span className="text-body-sm font-medium text-foreground">{messages.copy13}</span>
            <span className="flex items-center gap-2 text-caption text-subtle-foreground">
              {balanceHistory.length}{messages.entry}<ChevronRightIcon className="size-4 transition-transform group-open:rotate-90" aria-hidden />
            </span>
          </summary>
          <div className="flex flex-col gap-3 border-t border-border px-4 py-4">
            {balanceHistory.length === 0 ? (
              <EmptyState icon={WalletIcon} title={messages.title3} className="py-4" />
            ) : renderBalanceHistory(balanceHistory)}
          </div>
        </details>
      </FadeIn>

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

function PaymentRow({
  row,
}: {
  row: {
    id: string;
    title: string;
    dueDate: Date;
    status: PaymentStatus;
    collectionStatus: CollectionStatus;
    netAmountDueSatang: number;
  };
}) {
  return (
    <Pressable>
      <Link
        href={`/payments/${row.id}`}
        className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-md border border-border bg-card px-4 py-3 transition-colors outline-none hover:border-primary hover:shadow-sm focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring"
      >
        <span className="flex min-w-0 flex-col items-start gap-1 text-left">
          <span className="line-clamp-2 w-full min-w-0 whitespace-normal break-words text-body-sm font-medium text-foreground">{row.title}</span>
          <span className="text-caption text-subtle-foreground">
            {row.collectionStatus === "cancelled" ? messages.text6 : formatMessage(messages.text7, { dueDate: `${formatDateTime(row.dueDate)}` })}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-3">
          <span className="flex flex-col items-end gap-1">
            <MoneyAmount satang={row.netAmountDueSatang} className="text-body-sm font-medium text-foreground" />
            {row.collectionStatus === "cancelled"
              ? <CollectionStatusBadge status="cancelled" />
              : <PaymentStatusBadge status={row.status} dueDate={row.dueDate} />}
            <span className={cn(
              "inline-flex items-center gap-1 rounded-md border px-2 py-1 text-caption font-semibold",
              row.collectionStatus === "cancelled"
                ? "border-border text-accent"
                : row.status === "unpaid" || row.status === "rejected"
                  ? "border-primary/25 bg-primary-soft text-primary"
                  : "border-border text-accent"
            )}>
              {row.collectionStatus === "cancelled"
                ? messages.view3
              : row.status === "unpaid"
                  ? messages.text8
                  : row.status === "rejected"
                    ? messages.submit
                    : messages.view4}
              <ChevronRightIcon className="size-3.5" aria-hidden />
            </span>
          </span>
        </span>
      </Link>
    </Pressable>
  );
}
