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
import { AdminPage } from "@/components/admin-ui/admin-page";
import { AdminPageHeader } from "@/components/admin-ui/page-header";
import { DataPanel } from "@/components/admin-ui/data-panel";
import { getSettings } from "@/lib/settings/get-settings";
import { formatCohortLabel } from "@/lib/cohorts/label";

export default async function AdminBalancePage({ params }: { params: Promise<{ cohort: string }> }) {
  const { cohort: cohortCode } = await params;
  const { cohort, groupId, user } = await requireCohortAdminPage(cohortCode);
  const [summary, entries, monthlySeries, settings] = await Promise.all([
    getTreasurySummary(groupId),
    listTreasuryEntries({ groupId, limit: 100, skip: 0 }),
    getTreasuryMonthlySeries(groupId),
    getSettings(),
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
  const scope = {
    kind: "cohort" as const,
    cohortCode: cohort.cohortCode,
    label: formatCohortLabel(cohort, settings.currentAcademicYear),
    status: cohort.status,
  };

  return (
    <AdminPage>
      <AdminPageHeader
        scope={scope}
        crumbs={user.isSuperAdmin ? [{ href: "/admin", label: "ทุกรุ่น" }] : undefined}
        title="ยอดเงินกลาง"
        description={`เฉพาะรุ่น ${cohort.cohortCode} · จัดการเงินกองกลางและบันทึกที่มาของรายรับรายจ่าย`}
        actions={(
          <>
            <AddTreasuryEntryDialog entryType="income" cohortCode={cohortCode} />
            <AddTreasuryEntryDialog entryType="expense" cohortCode={cohortCode} />
          </>
        )}
      />

      <FadeIn>
        <TreasurySummaryCards summary={summary} />
      </FadeIn>

      <FadeIn delay={0.05}>
        <section className="grid min-w-0 gap-6 @4xl/page:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <TreasuryTrendChart points={monthlySeries} />
          <IncomeSourceDonut breakdown={summary} />
        </section>
      </FadeIn>

      <FadeIn delay={0.1}>
        <DataPanel
          title="รายการกองกลาง"
          count={rows.length}
          description="รายการที่ยกเลิกแล้วจะแสดงไว้เพื่อความโปร่งใส แต่ไม่รวมในยอดรวม"
          footer={`เฉพาะรุ่น ${cohort.cohortCode} · แสดง ${rows.length} รายการล่าสุด`}
        >
          <TreasuryEntryTable entries={rows} canManage cohortCode={cohortCode} />
        </DataPanel>
      </FadeIn>
    </AdminPage>
  );
}
