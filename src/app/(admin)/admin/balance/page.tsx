import { AddTreasuryEntryDialog } from "@/components/treasury/add-treasury-entry-dialog";
import { TreasuryEntryTable, type TreasuryEntryRow } from "@/components/treasury/treasury-entry-table";
import { TreasurySummaryCards } from "@/components/treasury/treasury-summary-cards";
import { listTreasuryEntries } from "@/lib/treasury/entries";
import { getTreasurySummary } from "@/lib/treasury/summary";

export default async function AdminBalancePage() {
  const [summary, entries] = await Promise.all([
    getTreasurySummary(),
    listTreasuryEntries({ limit: 100, skip: 0 }),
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
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="font-heading text-h2 text-foreground">ยอดเงินกลาง</h1>
          <p className="text-body-sm text-subtle-foreground">จัดการเงินกองกลางและบันทึกที่มาของรายรับรายจ่าย</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <AddTreasuryEntryDialog entryType="income" />
          <AddTreasuryEntryDialog entryType="expense" />
        </div>
      </div>
      <TreasurySummaryCards summary={summary} />
      <section className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="font-heading text-h3 text-foreground">รายการกองกลาง</h2>
          <p className="text-body-sm text-subtle-foreground">รายการที่ยกเลิกแล้วจะแสดงไว้เพื่อความโปร่งใส แต่ไม่รวมในยอดรวม</p>
        </div>
        <TreasuryEntryTable entries={rows} canManage />
      </section>
    </main>
  );
}
