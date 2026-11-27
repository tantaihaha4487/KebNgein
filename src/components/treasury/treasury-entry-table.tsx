import { treasuryTreasuryEntryTableMessages as messages } from "@/i18n/messages/th/admin/treasury";

import { CalendarDaysIcon, FileImageIcon, ReceiptTextIcon, XCircleIcon } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { MoneyAmount } from "@/components/ui/money-amount";
import { TreasuryEntryBadge } from "@/components/ui/status-badge";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { VoidTreasuryEntryDialog } from "@/components/treasury/void-treasury-entry-dialog";
import { formatDate } from "@/lib/format-date";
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

function EntryAmount({ entry }: { entry: TreasuryEntryRow }) {
  const voided = entry.status === "voided";
  return (
    <MoneyAmount
      satang={entry.entryType === "expense" ? -entry.amountSatang : entry.amountSatang}
      showPlus={entry.entryType === "income"}
      className={cn(
        "text-body-sm font-medium",
        entry.entryType === "expense" ? "text-destructive" : "text-success-foreground",
        voided && "text-subtle-foreground line-through"
      )}
    />
  );
}

function ReceiptLink({ entry }: { entry: TreasuryEntryRow }) {
  if (!entry.receiptFileId) {
    return <span className="text-subtle-foreground" aria-label={messages.emptyAriaLabel}>—</span>;
  }

  return (
    <a
      href={`/api/treasury/entries/${entry.id}/receipt`}
      target="_blank"
      rel="noreferrer"
      className="inline-flex min-h-11 items-center gap-1.5 text-body-sm font-medium text-accent underline-offset-4 hover:underline focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring"
    >
      <FileImageIcon className="size-4" aria-hidden />{messages.view}</a>
  );
}

function EntryTitle({ entry }: { entry: TreasuryEntryRow }) {
  const voided = entry.status === "voided";
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className={cn("text-body-sm font-medium", voided && "text-subtle-foreground line-through")}>
        {entry.title}
      </span>
      {entry.note && <span className="text-caption text-subtle-foreground">{entry.note}</span>}
      {voided && entry.voidReason && (
        <span className="text-caption text-destructive">{messages.copy}{entry.voidReason}</span>
      )}
    </div>
  );
}

export function TreasuryEntryTable({
  entries,
  canManage,
  cohortCode,
}: {
  entries: TreasuryEntryRow[];
  canManage: boolean;
  cohortCode?: string;
}) {
  if (entries.length === 0) {
    return (
      <EmptyState
        icon={ReceiptTextIcon}
        title={messages.title}
        description={messages.description}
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
    <div className="min-w-0">
      <div className="flex flex-col sm:hidden" aria-label={messages.ariaLabel}>
        {entries.map((entry) => {
          const voided = entry.status === "voided";
          return (
            <article
              key={entry.id}
              data-testid="treasury-entry"
              className={cn(
                "flex flex-col gap-3 border-b border-border px-4 py-4",
                voided && "bg-secondary/50"
              )}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <span
                    className={cn(
                      "flex size-9 shrink-0 items-center justify-center rounded-md",
                      entry.entryType === "income"
                        ? "bg-success/[0.12] text-success-foreground"
                        : "bg-destructive/[0.08] text-destructive-hover",
                      voided && "bg-secondary text-subtle-foreground"
                    )}
                  >
                    <CalendarDaysIcon className="size-4" aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <EntryTitle entry={entry} />
                    <p className="mt-1 text-caption text-subtle-foreground">{messages.copy2}{formatDate(entry.occurredOn)}</p>
                  </div>
                </div>
                <TreasuryEntryBadge entryType={entry.entryType} status={entry.status} />
              </div>
              <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
                <span className="text-caption text-subtle-foreground">{messages.amount}</span>
                <EntryAmount entry={entry} />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
                <ReceiptLink entry={entry} />
                {canManage && cohortCode && (
                  voided ? (
                    <span className="inline-flex min-h-11 items-center gap-1.5 text-body-sm text-subtle-foreground">
                      <XCircleIcon className="size-4" aria-hidden />{messages.cancel}</span>
                  ) : (
                    <VoidTreasuryEntryDialog entryId={entry.id} title={entry.title} cohortCode={cohortCode} />
                  )
                )}
              </div>
            </article>
          );
        })}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-md bg-secondary px-4 py-3 text-body-sm">
          <span className="font-medium">{messages.copy3}</span>
          <span className="grid grid-cols-[auto_auto] items-baseline justify-end gap-x-2 gap-y-1 text-caption">
            <span>{messages.copy4}</span><MoneyAmount satang={activeIncome} showPlus className="text-body-sm font-medium" />
            <span>{messages.copy5}</span><MoneyAmount satang={-activeExpense} className="text-body-sm font-medium" />
          </span>
        </div>
      </div>

      <div className="hidden sm:block">
        <Table>
          <TableHeader>
            <TableRow className="bg-secondary/50 hover:bg-secondary/50">
              <TableHead>{messages.date}</TableHead>
              <TableHead>{messages.entry}</TableHead>
              <TableHead>{messages.copy6}</TableHead>
              <TableHead className="text-right">{messages.amount}</TableHead>
              <TableHead>{messages.copy7}</TableHead>
              {canManage && <TableHead className="text-right">{messages.copy8}</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {entries.map((entry) => {
              const voided = entry.status === "voided";
              return (
                <TableRow key={entry.id} data-testid="treasury-entry" className={cn("h-16", voided && "bg-secondary/40")}>
                  <TableCell className={cn("text-body-sm text-subtle-foreground", voided && "line-through")}>
                    <span className="inline-flex items-center gap-2">
                      <CalendarDaysIcon className="size-4 text-subtle-foreground" aria-hidden />
                      {formatDate(entry.occurredOn)}
                    </span>
                  </TableCell>
                  <TableCell className="min-w-48 whitespace-normal">
                    <EntryTitle entry={entry} />
                  </TableCell>
                  <TableCell>
                    <TreasuryEntryBadge entryType={entry.entryType} status={entry.status} />
                  </TableCell>
                  <TableCell className="text-right">
                    <EntryAmount entry={entry} />
                  </TableCell>
                  <TableCell>
                    <ReceiptLink entry={entry} />
                  </TableCell>
                  {canManage && cohortCode && (
                    <TableCell className="text-right">
                      {voided ? (
                        <span className="inline-flex items-center gap-1.5 text-body-sm text-subtle-foreground">
                          <XCircleIcon className="size-4" aria-hidden />{messages.cancel}</span>
                      ) : (
                        <VoidTreasuryEntryDialog entryId={entry.id} title={entry.title} cohortCode={cohortCode} />
                      )}
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell colSpan={3}>{messages.copy3}</TableCell>
              <TableCell className="text-right text-body-sm">
                <span className="grid w-full grid-cols-[auto_auto] items-baseline justify-end gap-x-2 gap-y-1 text-caption">
                  <span>{messages.copy4}</span><MoneyAmount satang={activeIncome} showPlus className="text-body-sm font-medium" />
                  <span>{messages.copy5}</span><MoneyAmount satang={-activeExpense} className="text-body-sm font-medium" />
                </span>
              </TableCell>
              <TableCell colSpan={canManage ? 2 : 1} />
            </TableRow>
          </TableFooter>
        </Table>
      </div>
    </div>
  );
}
