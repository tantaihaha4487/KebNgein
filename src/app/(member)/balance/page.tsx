import { requireActiveMemberPage } from "@/lib/auth/page-session";
import { notFound } from "next/navigation";
import Link from "next/link";
import { TreasuryEntryTable, type TreasuryEntryRow } from "@/components/treasury/treasury-entry-table";
import { TreasurySummaryCards } from "@/components/treasury/treasury-summary-cards";
import { FadeIn } from "@/components/motion/fade-in";
import { IncomeSourceDonut } from "@/components/charts/income-source-donut";
import { TreasuryTrendChart } from "@/components/charts/treasury-trend-chart";
import { ArrowLeftIcon, WalletCardsIcon } from "lucide-react";
import { listTreasuryEntries } from "@/lib/treasury/entries";
import { getTreasurySummary } from "@/lib/treasury/summary";
import { getTreasuryMonthlySeries } from "@/lib/reports/finance-charts";
import { getCohortById } from "@/lib/cohorts";
import { formatCohortFundLabel } from "@/components/member/fund-label";

export default async function MemberBalancePage() {
  const user = await requireActiveMemberPage();
  if (!user.groupId) notFound();
  const [summary, entries, cohort, monthlySeries] = await Promise.all([
    getTreasurySummary(user.groupId),
    listTreasuryEntries({ groupId: user.groupId, limit: 100, skip: 0 }),
    getCohortById(user.groupId),
    getTreasuryMonthlySeries(user.groupId),
  ]);
  if (!cohort) notFound();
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
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-8">
      <FadeIn>
        <div className="flex flex-col gap-3">
          <Link
            href="/dashboard"
            className="inline-flex min-h-11 w-fit items-center gap-2 rounded-md text-body-sm font-medium text-accent outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/25"
          >
            <ArrowLeftIcon className="size-4" aria-hidden />
            กลับแดชบอร์ด
          </Link>
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-md bg-secondary text-primary">
              <WalletCardsIcon className="size-5" aria-hidden />
            </span>
            <div className="flex min-w-0 flex-col gap-1">
              <h1 className="font-heading text-h2 text-foreground">{formatCohortFundLabel(cohort.cohortCode)}</h1>
              <p className="text-body-sm text-subtle-foreground">เงินส่วนรวมของสมาชิกในรุ่นนี้ ไม่ใช่ยอดคงเหลือส่วนตัวของคุณ</p>
            </div>
          </div>
        </div>
      </FadeIn>
      <FadeIn delay={0.05}>
        <TreasurySummaryCards summary={summary} />
      </FadeIn>
      <FadeIn delay={0.1}>
        <section className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <div
            data-member-balance-chart
            className="min-w-0 rounded-lg focus-within:ring-3 focus-within:ring-ring/25"
          >
            <TreasuryTrendChart points={monthlySeries} />
          </div>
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
          <TreasuryEntryTable entries={rows} canManage={false} />
        </section>
      </FadeIn>
    </main>
  );
}
