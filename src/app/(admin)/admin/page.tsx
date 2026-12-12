import { adminAdminPageMessages as messages } from "@/i18n/messages/th/admin/app";
import { formatMessage } from "@/i18n/format-message";

import { Types } from "mongoose";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowRightIcon, CheckCircle2Icon, ChevronDownIcon, ChevronRightIcon, Layers3Icon, UserCheckIcon } from "lucide-react";
import type { Session } from "next-auth";
import { FadeIn } from "@/components/motion/fade-in";
import { OwnPaymentsNotice } from "@/components/admin/own-payments-notice";
import { AdminPage } from "@/components/admin-ui/admin-page";
import { AdminPageHeader } from "@/components/admin-ui/page-header";
import { CohortMonogram } from "@/components/admin-ui/cohort-monogram";
import { ReportDashboardCard, WhenNoOpenReports } from "@/components/problem-reports/dashboard-card";
import { WorkQueue } from "@/components/admin-ui/work-queue";
import { DataPanel } from "@/components/admin-ui/data-panel";
import { RowCard, RowCardList } from "@/components/admin-ui/responsive-rows";
import { EmptyState } from "@/components/ui/empty-state";
import { MoneyAmount } from "@/components/ui/money-amount";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { buttonVariants } from "@/components/ui/button";
import { requireActiveMemberPage, requireSuperAdminPage } from "@/lib/auth/page-session";
import { AuthorizationError, requireAnyAdmin } from "@/lib/auth/session";
import { formatCohortLabel, getCohortById, listCohorts } from "@/lib/cohorts";
import { OVERDUE_PERSISTED_STATUSES } from "@/lib/billing/overdue";
import { CollectionModel, PaymentModel, TreasuryEntryModel, UserModel } from "@/lib/db/models";
import { dbConnect } from "@/lib/db/connect";
import { getSettings } from "@/lib/settings/get-settings";
import { cn } from "@/lib/utils";

type CohortOverview = {
  cohort: Awaited<ReturnType<typeof listCohorts>>[number];
  members: number;
  activeCollections: number;
  pendingReviews: number;
  outstandingSatang: number;
  centralBalanceSatang: number;
};

type CountByGroup = {
  _id: Types.ObjectId;
  count: number;
};

type DashboardByGroup = {
  _id: Types.ObjectId;
  expectedSatang: number;
  paidSatang: number;
  overdueCount: number;
};

type PendingReviewsByGroup = CountByGroup;

type CollectedByGroup = {
  _id: Types.ObjectId;
  total: number;
};

type TreasuryByGroup = {
  _id: {
    groupId: Types.ObjectId;
    entryType: string;
  };
  total: number;
};

export default async function AdminOverviewPage() {
  await requireActiveMemberPage();
  let admin: Session["user"];
  try {
    admin = await requireAnyAdmin();
  } catch (error) {
    if (error instanceof AuthorizationError) redirect("/dashboard");
    throw error;
  }

  // Group admins continue to land directly on their own cohort dashboard.
  if (!admin.isSuperAdmin) {
    if (!admin.groupId) notFound();
    const cohort = await getCohortById(admin.groupId);
    if (!cohort) notFound();
    redirect(`/admin/${cohort.cohortCode}`);
  }

  await requireSuperAdminPage();
  await dbConnect();
  const [cohorts, settings, pendingUsers] = await Promise.all([
    listCohorts({ includeArchived: true }),
    getSettings(),
    UserModel.countDocuments({ status: "pending" }),
  ]);
  const overview = await buildCohortOverview(cohorts);
  // Keep the existing order: cohorts with the most review work first, then cohort code.
  const active = overview
    .filter((row) => row.cohort.status === "active")
    .sort((a, b) => b.pendingReviews - a.pendingReviews || a.cohort.cohortCode.localeCompare(b.cohort.cohortCode));
  const archived = overview
    .filter((row) => row.cohort.status === "archived")
    .sort((a, b) => a.cohort.cohortCode.localeCompare(b.cohort.cohortCode));
  const queueItems = [
    {
      href: "/admin/system/pending",
      icon: UserCheckIcon,
      label: messages.label,
      count: pendingUsers,
      tone: "attention" as const,
    },
  ];

  return (
    <AdminPage>
      <AdminPageHeader
        scope={{ kind: "system" }}
        title={messages.title}
        description={formatMessage(messages.description, { currentAcademicYear: `${settings.currentAcademicYear}`, length: `${active.length.toLocaleString("th-TH")}` })}
        actions={
          <>
            <Link href="/admin/system/batches/new" className={cn(buttonVariants())}>{messages.actions}</Link>
            <div className="grid grid-cols-2 gap-2 @2xl/page:flex">
              <Link href="/admin/system/cohorts" className={cn(buttonVariants({ variant: "outline" }))}>{messages.actions2}</Link>
              <Link href="/admin/system/settings#academic-year" className={cn(buttonVariants({ variant: "outline" }))}>{messages.actions3}</Link>
            </div>
          </>
        }
      />

      <OwnPaymentsNotice user={admin} />

      <FadeIn>
        {queueItems.some((item) => item.count > 0) ? (
          <WorkQueue
            title={messages.title2}
            items={queueItems}
            emptyTitle={messages.emptyTitle}
            emptyDescription={messages.emptyDescription}
          />
        ) : (
          // Nothing to act on: one quiet line, so the ledger stays the focus of the page.
          <WhenNoOpenReports><p role="status" className="flex min-h-12 items-center gap-3 rounded-md border border-success/20 bg-success/[0.06] px-4 py-3 text-body-sm sm:px-6">
            <CheckCircle2Icon aria-hidden className="size-5 shrink-0 text-success-foreground" />
            <span className="font-medium text-success-foreground">{messages.emptyTitle}</span>
            <span className="hidden text-subtle-foreground sm:inline">{messages.emptyDescription}</span>
          </p></WhenNoOpenReports>
        )}
      </FadeIn>

      <ReportDashboardCard />

      <FadeIn delay={0.05}>
        <DataPanel
          id="active-cohort-ledger"
          title={messages.title3}
          count={active.length}
          footer={messages.footer}
          elevated
        >
          {active.length === 0 ? (
            <EmptyState
              icon={Layers3Icon}
              title={messages.title4}
              description={messages.createDescription}
              action={<Link href="/admin/system/cohorts" className={cn(buttonVariants())}>{messages.action}<ArrowRightIcon aria-hidden /></Link>}
            />
          ) : (
            <CohortLedger rows={active} academicYear={settings.currentAcademicYear} />
          )}
        </DataPanel>
      </FadeIn>

      <FadeIn delay={0.1}>
        <details className="group overflow-hidden rounded-md border border-border bg-card">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 outline-none focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring sm:px-6">
            <span className="font-heading text-h4 text-foreground">{messages.copy}{archived.length.toLocaleString("th-TH")})</span>
            <ChevronDownIcon aria-hidden className="size-4 shrink-0 text-subtle-foreground transition-transform group-open:rotate-180" />
          </summary>
          <div className="border-t border-border">
            {archived.length === 0 ? (
              <EmptyState icon={Layers3Icon} title={messages.title5} />
            ) : (
              <CohortLedger rows={archived} academicYear={settings.currentAcademicYear} />
            )}
          </div>
        </details>
      </FadeIn>
    </AdminPage>
  );
}

/**
 * The system overview is rendered for every cohort, so keep all cohort-scoped
 * totals in a handful of grouped queries instead of issuing one query fan-out
 * per cohort. The predicates mirror the cohort dashboard and treasury helpers.
 */
async function buildCohortOverview(
  cohorts: Awaited<ReturnType<typeof listCohorts>>
): Promise<CohortOverview[]> {
  if (cohorts.length === 0) return [];

  const groupIds = cohorts.map((cohort) => new Types.ObjectId(String(cohort._id)));
  const now = new Date();
  const [memberRows, collectionRows, dashboardRows, pendingReviewRows, collectedRows, treasuryRows] = await Promise.all([
    UserModel.aggregate<CountByGroup>([
      { $match: { groupId: { $in: groupIds }, status: "active", studentRecordId: { $ne: null } } },
      { $group: { _id: "$groupId", count: { $sum: 1 } } },
    ]),
    CollectionModel.aggregate<CountByGroup>([
      { $match: { groupId: { $in: groupIds }, status: "active" } },
      { $group: { _id: "$groupId", count: { $sum: 1 } } },
    ]),
    PaymentModel.aggregate<DashboardByGroup>([
      { $match: { groupId: { $in: groupIds } } },
      {
        $lookup: {
          from: "collections",
          let: { collectionId: "$collectionId" },
          pipeline: [
            { $match: { $expr: { $and: [{ $eq: ["$_id", "$$collectionId"] }, { $eq: ["$status", "active"] }] } } },
            { $project: { _id: 1, dueDate: 1 } },
          ],
          as: "collection",
        },
      },
      { $unwind: "$collection" },
      {
        $group: {
          _id: "$groupId",
          expectedSatang: { $sum: "$netAmountDueSatang" },
          paidSatang: {
            $sum: {
              $cond: [{ $in: ["$status", ["paid", "paid_by_credit"]] }, "$paidAmountSatang", 0],
            },
          },
          overdueCount: {
            $sum: {
              $cond: [
                { $and: [{ $lt: ["$collection.dueDate", now] }, { $in: ["$status", OVERDUE_PERSISTED_STATUSES] }] },
                1,
                0,
              ],
            },
          },
        },
      },
    ]),
    PaymentModel.aggregate<PendingReviewsByGroup>([
      { $match: { groupId: { $in: groupIds }, status: "pending_review" } },
      {
        $lookup: {
          from: "collections",
          localField: "collectionId",
          foreignField: "_id",
          as: "collection",
        },
      },
      // Preserve the existing rule: pending reviews in cancelled collections
      // are frozen and excluded from the work queue.
      { $match: { "collection.status": { $ne: "cancelled" } } },
      { $group: { _id: "$groupId", count: { $sum: 1 } } },
    ]),
    PaymentModel.aggregate<CollectedByGroup>([
      { $match: { groupId: { $in: groupIds }, status: "paid" } },
      { $group: { _id: "$groupId", total: { $sum: "$paidAmountSatang" } } },
    ]),
    TreasuryEntryModel.aggregate<TreasuryByGroup>([
      { $match: { groupId: { $in: groupIds }, status: "active" } },
      { $group: { _id: { groupId: "$groupId", entryType: "$entryType" }, total: { $sum: "$amountSatang" } } },
    ]),
  ]);

  const membersByGroup = new Map(memberRows.map((row) => [String(row._id), row.count]));
  const collectionsByGroup = new Map(collectionRows.map((row) => [String(row._id), row.count]));
  const dashboardByGroup = new Map(dashboardRows.map((row) => [String(row._id), row]));
  const pendingReviewsByGroup = new Map(pendingReviewRows.map((row) => [String(row._id), row.count]));
  const collectedByGroup = new Map(collectedRows.map((row) => [String(row._id), row.total]));
  const treasuryByGroup = new Map<string, { income: number; expense: number }>();
  for (const row of treasuryRows) {
    const groupId = String(row._id.groupId);
    const current = treasuryByGroup.get(groupId) ?? { income: 0, expense: 0 };
    if (row._id.entryType === "income") current.income = row.total;
    if (row._id.entryType === "expense") current.expense = row.total;
    treasuryByGroup.set(groupId, current);
  }

  return cohorts.map((cohort) => {
    const groupId = String(cohort._id);
    const dashboard = dashboardByGroup.get(groupId);
    const treasury = treasuryByGroup.get(groupId) ?? { income: 0, expense: 0 };
    const openingBalanceSatang = cohort.settings.treasuryOpeningBalanceSatang ?? 0;
    const totalExpectedSatang = dashboard?.expectedSatang ?? 0;
    const totalPaidSatang = dashboard?.paidSatang ?? 0;
    return {
      cohort,
      members: membersByGroup.get(groupId) ?? 0,
      activeCollections: collectionsByGroup.get(groupId) ?? 0,
      pendingReviews: pendingReviewsByGroup.get(groupId) ?? 0,
      outstandingSatang: Math.max(0, totalExpectedSatang - totalPaidSatang),
      centralBalanceSatang: openingBalanceSatang + (collectedByGroup.get(groupId) ?? 0) + treasury.income - treasury.expense,
    };
  });
}

function CohortLedger({ rows, academicYear }: { rows: CohortOverview[]; academicYear: number }) {
  return (
    <>
      <div className="hidden @4xl/page:block">
        <Table aria-label={messages.ariaLabel}>
          <TableHeader>
            <TableRow>
              <TableHead>{messages.cohort}</TableHead>
              <TableHead className="text-right">{messages.members}</TableHead>
              <TableHead className="text-right">{messages.copy2}</TableHead>
              <TableHead className="text-right">{messages.copy3}</TableHead>
              <TableHead className="text-right">{messages.copy4}</TableHead>
              <TableHead className="text-right">{messages.copy5}</TableHead>
              <TableHead><span className="sr-only">{messages.copy6}</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <LedgerRow key={String(row.cohort._id)} row={row} academicYear={academicYear} />
            ))}
          </TableBody>
        </Table>
      </div>
      <RowCardList className="@4xl/page:hidden">
        {rows.map((row) => (
          <LedgerRowCard key={String(row.cohort._id)} row={row} academicYear={academicYear} />
        ))}
      </RowCardList>
    </>
  );
}

function LedgerRow({ row, academicYear }: { row: CohortOverview; academicYear: number }) {
  const label = formatCohortLabel(row.cohort, academicYear);
  return (
    <TableRow className="relative">
      <TableCell className="min-w-56">
        <Link href={`/admin/${row.cohort.cohortCode}`} className="group/link inline-flex min-h-11 items-center gap-3 rounded-sm after:absolute after:inset-0 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring">
          <CohortMonogram code={row.cohort.cohortCode} status={row.cohort.status} size="md" />
          <span className="min-w-0">
            <span className="block truncate font-medium text-foreground">{label}</span>
          </span>
        </Link>
      </TableCell>
      <TableCell className="text-right font-money tabular-nums">{row.members.toLocaleString("th-TH")}</TableCell>
      <TableCell className="text-right font-money tabular-nums">{row.activeCollections.toLocaleString("th-TH")}</TableCell>
      <TableCell className={cn("text-right font-money tabular-nums", row.pendingReviews > 0 && "font-medium text-warning-foreground")}>
        {row.pendingReviews.toLocaleString("th-TH")}
      </TableCell>
      <TableCell className="text-right"><MoneyAmount satang={row.outstandingSatang} className="ml-auto text-body-sm" numberClassName="text-body-sm font-medium" currencyClassName="text-body-sm" /></TableCell>
      <TableCell className="text-right"><MoneyAmount satang={row.centralBalanceSatang} className="ml-auto text-body-sm" numberClassName="text-body-sm font-medium" currencyClassName="text-body-sm" /></TableCell>
      <TableCell className="w-10"><ChevronRightIcon aria-hidden className="size-4 text-subtle-foreground" /></TableCell>
    </TableRow>
  );
}

function LedgerRowCard({ row, academicYear }: { row: CohortOverview; academicYear: number }) {
  const label = formatCohortLabel(row.cohort, academicYear);
  return (
    <RowCard
      href={`/admin/${row.cohort.cohortCode}`}
      title={<span className="flex min-w-0 items-center gap-3"><CohortMonogram code={row.cohort.cohortCode} status={row.cohort.status} size="md" /><span className="truncate">{label}</span></span>}
      className="transition-colors hover:bg-muted/50"
    >
      <div className="grid grid-cols-2 gap-x-4 gap-y-3">
        <LedgerMetric label={messages.members} value={row.members.toLocaleString("th-TH")} />
        <LedgerMetric label={messages.copy2} value={row.activeCollections.toLocaleString("th-TH")} />
        <LedgerMetric label={messages.copy3} value={row.pendingReviews.toLocaleString("th-TH")} attention={row.pendingReviews > 0} />
        <div><p className="text-caption text-subtle-foreground">{messages.copy4}</p><MoneyAmount satang={row.outstandingSatang} className="text-body-sm" numberClassName="text-body-sm font-medium" currencyClassName="text-body-sm" /></div>
        <div className="col-span-2 border-t border-border pt-3"><p className="text-caption text-subtle-foreground">{messages.copy5}</p><MoneyAmount satang={row.centralBalanceSatang} className="text-body-sm" numberClassName="text-body-sm font-medium" currencyClassName="text-body-sm" /></div>
      </div>
    </RowCard>
  );
}

function LedgerMetric({ label, value, attention = false }: { label: string; value: string; attention?: boolean }) {
  return <div><p className="text-caption text-subtle-foreground">{label}</p><p className={cn("font-money text-body-sm tabular-nums", attention && "font-medium text-warning-foreground")}>{value}</p></div>;
}
