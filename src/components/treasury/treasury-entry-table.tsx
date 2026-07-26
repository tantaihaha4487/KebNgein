import { FileImageIcon, ReceiptTextIcon, XCircleIcon } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { TreasuryEntryBadge } from "@/components/ui/status-badge";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { VoidTreasuryEntryDialog } from "@/components/treasury/void-treasury-entry-dialog";
import { formatDateTime } from "@/lib/format-date";
import { formatBahtWithUnit } from "@/lib/validation/amount";
import type { TreasuryEntryStatus, TreasuryEntryType } from "@/lib/constants";
import { cn } from "@/lib/utils";

export type TreasuryEntryRow = {
  id: string;
  entryType: TreasuryEntryType;
  title: string;
  amountSatang: number;
  occurredOn: Date | string;
  note: string | null;
  receiptFileId: string | null;
  status: TreasuryEntryStatus;
  voidReason: string | null;
};

export function TreasuryEntryTable({
  entries,
  canManage,
}: {
  entries: TreasuryEntryRow[];
  canManage: boolean;
}) {
  if (entries.length === 0) {
    return (
      <EmptyState
        icon={ReceiptTextIcon}
        title="ยังไม่มีรายการกองกลาง"
        description="รายรับและรายจ่ายของกลุ่มจะแสดงที่นี่"
      />
    );
  }

  const activeIncome = entries
    .filter((entry) => entry.status === "active" && entry.entryType === "income")
    .reduce((sum, entry) => sum + entry.amountSatang, 0);
  const activeExpense = entries
    .filter((entry) => entry.status === "active" && entry.entryType === "expense")
    .reduce((sum, entry) => sum + entry.amountSatang, 0);

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>วันที่</TableHead>
          <TableHead>รายการ</TableHead>
          <TableHead>ประเภท</TableHead>
          <TableHead className="text-right">จำนวนเงิน</TableHead>
          <TableHead>ใบเสร็จ</TableHead>
          {canManage && <TableHead className="text-right">จัดการ</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {entries.map((entry) => {
          const voided = entry.status === "voided";
          return (
            <TableRow key={entry.id} className={cn(voided && "text-subtle-foreground line-through")}>
              <TableCell className={cn("text-body-sm", voided && "line-through")}>{formatDateTime(entry.occurredOn)}</TableCell>
              <TableCell className={cn("min-w-48 whitespace-normal", voided && "line-through")}>
                <div className="flex flex-col gap-1">
                  <span className="text-body-sm font-medium">{entry.title}</span>
                  {entry.note && <span className="text-caption text-subtle-foreground">{entry.note}</span>}
                  {voided && entry.voidReason && (
                    <span className="text-caption text-destructive">เหตุผล: {entry.voidReason}</span>
                  )}
                </div>
              </TableCell>
              <TableCell>
                <TreasuryEntryBadge entryType={entry.entryType} status={entry.status} />
              </TableCell>
              <TableCell className={cn("text-right font-money text-body-sm font-medium", voided && "line-through")}>
                {entry.entryType === "expense" ? "-" : "+"}{formatBahtWithUnit(entry.amountSatang)}
              </TableCell>
              <TableCell>
                {entry.receiptFileId ? (
                  <a
                    href={`/api/treasury/entries/${entry.id}/receipt`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-body-sm text-accent underline-offset-4 hover:underline"
                  >
                    <FileImageIcon className="size-4" aria-hidden />
                    ดูใบเสร็จ
                  </a>
                ) : (
                  <span className="text-subtle-foreground" aria-label="ไม่มีใบเสร็จ">—</span>
                )}
              </TableCell>
              {canManage && (
                <TableCell className="text-right">
                  {voided ? (
                    <XCircleIcon className="ml-auto size-4 text-subtle-foreground" aria-label="ยกเลิกแล้ว" />
                  ) : (
                    <VoidTreasuryEntryDialog entryId={entry.id} title={entry.title} />
                  )}
                </TableCell>
              )}
            </TableRow>
          );
        })}
      </TableBody>
      <TableFooter>
        <TableRow>
          <TableCell colSpan={3}>รวมรายการที่มีผล</TableCell>
          <TableCell className="text-right font-money text-body-sm">
            +{formatBahtWithUnit(activeIncome)} / -{formatBahtWithUnit(activeExpense)}
          </TableCell>
          <TableCell colSpan={canManage ? 2 : 1} />
        </TableRow>
      </TableFooter>
    </Table>
  );
}
