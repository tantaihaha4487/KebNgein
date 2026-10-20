import { requireCohortAdminPage } from "@/lib/auth/page-session";
import { AddTreasuryEntryDialog } from "@/components/treasury/add-treasury-entry-dialog";
import { TreasuryEntryTable, type TreasuryEntryRow } from "@/components/treasury/treasury-entry-table";
import { TreasurySummaryCards } from "@/components/treasury/treasury-summary-cards";
import { FadeIn } from "@/components/motion/fade-in";
import { IncomeSourceDonut } from "@/components/charts/income-source-donut";
import { TreasuryTrendChart } from "@/components/charts/treasury-trend-chart";
import { listTreasuryEntries } from "@/lib/treasury/entries";
import { getTreasurySummary } from "@/lib/treasury/summary";
import { getTreasuryMonthlySeries } from "@/lib/reports/finance-charts";
import { WalletCardsIcon } from "lucide-react";
import { ArchivedCohortBanner } from "@/components/cohort/archived-cohort-banner";

export default async function AdminBalancePage({ params }: { params: Promise<{ cohort: string }> }) {
  const { cohort: cohortCode } = await params;
  const { cohort, groupId } = await requireCohortAdminPage(cohortCode);
  const [summary, entries, monthlySeries] = await Promise.all([
    getTreasurySummary(groupId),
    listTreasuryEntries({ groupId, limit: 100, skip: 0 }),
    getTreasuryMonthlySeries(groupId),
  ]);
  const rows: TreasuryEntryRow[] = entries.map((entry) => ({
    id: String(entry._id),
    entryType: entry.entryType,
    title: entry.title,
    amountSatang: entry.amountSatang,
    occurredOn: entry.occurredOn,
    note: entry.note ?? null,
    receiptFileId: entry.receiptFileId ? String(entry.receiptFileId) : null,
    status: entry.status,
    voidReason: entry.voidReason ?? null,
  }));

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8">
      <ArchivedCohortBanner status={cohort.status} />
      <FadeIn>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-md bg-secondary text-primary">
              <WalletCardsIcon className="size-5" aria-hidden />
            </span>
            <div className="flex min-w-0 flex-col gap-1">
              <h1 className="font-heading text-h2 text-foreground">ยอดเงินกลาง</h1>
              <p className="text-body-sm text-subtle-foreground">จัดการเงินกองกลางและบันทึกที่มาของรายรับรายจ่าย</p>
            </div>
          </div>
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
            <AddTreasuryEntryDialog entryType="income" cohortCode={cohortCode} />
            <AddTreasuryEntryDialog entryType="expense" cohortCode={cohortCode} />
          </div>
        </div>
      </FadeIn>
      <FadeIn delay={0.05}>
        <TreasurySummaryCards summary={summary} />
      </FadeIn>
      <FadeIn delay={0.1}>
        <section className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <TreasuryTrendChart points={monthlySeries} />
          <IncomeSourceDonut breakdown={summary} />
        </section>
      </FadeIn>
      <FadeIn delay={0.15}>
        <section className="flex flex-col gap-4">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
            <div className="flex flex-col gap-1">
              <h2 className="font-heading text-h3 text-foreground">รายการกองกลาง</h2>
              <p className="text-body-sm text-subtle-foreground">รายการที่ยกเลิกแล้วจะแสดงไว้เพื่อความโปร่งใส แต่ไม่รวมในยอดรวม</p>
            </div>
            <span className="text-caption text-subtle-foreground">แสดง {rows.length} รายการล่าสุด</span>
          </div>
          <TreasuryEntryTable entries={rows} canManage cohortCode={cohortCode} />
        </section>
      </FadeIn>
    </main>
  );
}
