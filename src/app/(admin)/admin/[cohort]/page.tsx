import { adminAdminCohortPageMessages as messages } from "@/i18n/messages/th/admin/app";

import type { Types } from "mongoose";
import { requireCohortAdminPage } from "@/lib/auth/page-session";
import Link from "next/link";
import {
  BanknoteIcon,
  ClipboardCheckIcon,
  MailWarningIcon,
  ScaleIcon,
  UploadIcon,
  UsersIcon,
  type LucideIcon,
} from "lucide-react";
import { MoneyAmount } from "@/components/ui/money-amount";
import { buttonVariants } from "@/components/ui/button";
import { FadeIn } from "@/components/motion/fade-in";
import { OwnPaymentsNotice } from "@/components/admin/own-payments-notice";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, NotificationJobModel, PaymentModel, UserModel } from "@/lib/db/models";
import { cn } from "@/lib/utils";
import { findBalanceDrift } from "@/lib/balance/detect-balance-drift";
import { getAdminDashboardSummary } from "@/lib/billing/dashboard-summary";
import { getCohortSettings } from "@/lib/cohorts";
import { CollectionRateDonut } from "@/components/charts/collection-rate-donut";
import { CollectionProgressBars } from "@/components/charts/collection-progress-bars";
import { MobileChartsDisclosure } from "@/components/charts/mobile-charts-disclosure";
import { getActiveCollectionProgress } from "@/lib/reports/finance-charts";
import { AdminPage } from "@/components/admin-ui/admin-page";
import { AdminPageHeader } from "@/components/admin-ui/page-header";
import { StatStrip } from "@/components/admin-ui/stat-strip";
import { WorkQueue } from "@/components/admin-ui/work-queue";
import { formatCohortLabel } from "@/lib/cohorts/label";
import { hasConfiguredPaymentChannel } from "@/lib/validation/bank-account";
import { getSettings } from "@/lib/settings/get-settings";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { TriangleAlertIcon } from "lucide-react";

export default async function AdminDashboardPage({
  params,
}: {
  params: Promise<{ cohort: string }>;
}) {
  const { cohort: cohortCode } = await params;
  const { user: admin, groupId, cohort } = await requireCohortAdminPage(cohortCode);
  const cohortPath = `/admin/${cohort.cohortCode}`;
  await dbConnect();

  const [
    pendingSlips,
    activeMembers,
    activeCollections,
    failedJobs,
    balanceDrift,
    dashboardSummary,
    cohortSettings,
    collectionProgress,
    appSettings,
  ] =
    await Promise.all([
      PaymentModel.countDocuments({ groupId, status: "pending_review", collectionId: { $nin: await cancelledCollectionIds(groupId) } }),
      UserModel.countDocuments({ groupId, status: "active" }),
      CollectionModel.countDocuments({ groupId, status: "active" }),
      NotificationJobModel.countDocuments({ groupId, status: "failed" }),
      findBalanceDrift(groupId),
      getAdminDashboardSummary(groupId),
      getCohortSettings(groupId),
      getActiveCollectionProgress(groupId),
      getSettings(),
    ]);

  // Ordered by how much each demands of the admin, not alphabetically. A tile with a
  // non-zero count is work waiting, and says so in colour — so the page can be triaged at
  // a glance instead of read. Counts that are merely informational stay neutral, which is
  // what keeps the coloured ones meaningful.
  const tiles: {
    href: string;
    label: string;
    count: number;
    icon: LucideIcon;
    tone: "urgent" | "attention" | "neutral";
  }[] = [
    {
      href: `${cohortPath}/payments?status=pending_review`,
      label: messages.label,
      count: pendingSlips,
      icon: ClipboardCheckIcon,
      tone: "attention",
    },
    {
      href: `${cohortPath}/notifications?status=failed`,
      label: messages.label2,
      count: failedJobs,
      icon: MailWarningIcon,
      tone: "urgent",
    },
    {
      href: `${cohortPath}/members`,
      label: messages.label3,
      count: balanceDrift.length,
      icon: ScaleIcon,
      tone: "urgent",
    },
    {
      href: `${cohortPath}/collections`,
      label: messages.label4,
      count: activeCollections,
      icon: BanknoteIcon,
      tone: "neutral",
    },
    {
      href: `${cohortPath}/members`,
      label: messages.label5,
      count: activeMembers,
      icon: UsersIcon,
      tone: "neutral",
    },
  ];

  const scope = {
    kind: "cohort" as const,
    cohortCode: cohort.cohortCode,
    label: formatCohortLabel(cohort, appSettings.currentAcademicYear),
    status: cohort.status,
  };

  return (
    <AdminPage>
      <AdminPageHeader
        scope={scope}
        crumbs={admin.isSuperAdmin ? [{ href: "/admin", label: messages.label6 }] : undefined}
        title={messages.title}
        actions={(
          <>
            {cohort.status === "active" && (
              <Link href={`${cohortPath}/collections/new`} className={cn(buttonVariants())}>{messages.actions}</Link>
            )}
            {cohort.status === "active" && (
              <Link href={`${cohortPath}/collections#billing-cycles`} className={cn(buttonVariants({ variant: "outline" }))}>{messages.actions2}</Link>
            )}
            {admin.isSuperAdmin && (
              <Link href="/admin/system/students" className={cn(buttonVariants({ variant: "outline" }))}>
                <UploadIcon aria-hidden />{messages.actions3}</Link>
            )}
          </>
        )}
      />

      <OwnPaymentsNotice user={admin} />

      {!hasConfiguredPaymentChannel(cohortSettings) && (
        <Alert className="border-warning/40 bg-warning/[0.08]">
          <TriangleAlertIcon className="text-warning-foreground" aria-hidden />
          <div className="flex min-w-0 flex-col gap-1">
            <AlertTitle className="text-warning-foreground">{messages.copy}</AlertTitle>
            <AlertDescription>{messages.copy2}{" "}
              <Link className="font-medium text-warning-foreground underline-offset-4 hover:underline" href={`${cohortPath}/settings#settings-promptpay`}>{messages.copy3}</Link>
            </AlertDescription>
          </div>
        </Alert>
      )}

      <FadeIn>
        <section className="grid gap-6 @4xl/page:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] @4xl/page:items-start">
          <StatStrip
            elevated
            label={messages.label7}
            columns={2}
            items={[
              { label: messages.label8, value: <MoneyAmount satang={dashboardSummary.totalExpectedSatang} className="text-h2" /> },
              { label: messages.label9, value: <MoneyAmount satang={dashboardSummary.totalPaidSatang} className="text-h2" />, tone: "positive" },
              { label: messages.label10, value: <MoneyAmount satang={dashboardSummary.totalOutstandingSatang} className="text-h2" />, tone: "attention" },
              { label: messages.label11, value: <span className="inline-flex items-baseline"><span className="font-money text-h2">{dashboardSummary.overdueCount.toLocaleString("th-TH")}</span>{" "}<span className="text-body-sm text-subtle-foreground">{messages.entry}</span></span>, tone: dashboardSummary.overdueCount > 0 ? "urgent" : "neutral" },
            ]}
          />
          <div className="flex min-w-0 flex-col gap-3">
            <WorkQueue
              title={messages.title2}
              persistItems
              items={tiles.filter((tile) => tile.tone !== "neutral").map((tile) => ({
                href: tile.href,
                icon: tile.icon,
                label: tile.label,
                count: tile.count,
                tone: tile.tone,
              }))}
              emptyTitle={messages.emptyTitle}
            />
          </div>
        </section>
      </FadeIn>

      <FadeIn delay={0.05}>
        <MobileChartsDisclosure>
          <CollectionRateDonut
            paidSatang={dashboardSummary.totalPaidSatang}
            expectedSatang={dashboardSummary.totalExpectedSatang}
          />
          <CollectionProgressBars rows={collectionProgress} basePath={`${cohortPath}/collections`} />
        </MobileChartsDisclosure>
      </FadeIn>

    </AdminPage>
  );
}

/** Slips waiting in a cancelled collection are frozen, so they don't count as work to review. */
async function cancelledCollectionIds(groupId: string): Promise<Types.ObjectId[]> {
  return CollectionModel.distinct("_id", { groupId, status: "cancelled" }) as Promise<Types.ObjectId[]>;
}
