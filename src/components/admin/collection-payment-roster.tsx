"use client";

import { adminCollectionPaymentRosterMessages as messages } from "@/i18n/messages/th/admin/admin";


import { useState } from "react";
import { SearchIcon, XIcon } from "lucide-react";
import { ManualResendButton } from "@/components/admin/manual-resend-button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { MoneyAmount } from "@/components/ui/money-amount";
import { PaymentStatusBadge } from "@/components/ui/status-badge";
import { Button } from "@/components/ui/button";
import { RowCard, RowCardList } from "@/components/admin-ui/responsive-rows";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getDisplayPaymentStatus } from "@/lib/billing/overdue";
import type { CollectionStatus, PaymentStatus } from "@/lib/constants";

type CollectionPaymentRow = {
  id: string;
  memberName: string;
  studentId: string;
  originalAmountSatang: number;
  creditAppliedSatang: number;
  carriedDebtSatang: number;
  netAmountDueSatang: number;
  status: PaymentStatus;
};

const STATUS_OPTIONS: { value: "all" | PaymentStatus | "cancelled"; label: string }[] = [
  { value: "all", label: messages.label },
  { value: "pending_review", label: messages.pendingReview },
  { value: "unpaid", label: messages.unpaid },
  { value: "rejected", label: messages.rejected },
  { value: "overdue", label: messages.overdue },
  { value: "paid", label: messages.paid },
  { value: "paid_by_credit", label: messages.label2 },
  { value: "cancelled", label: messages.label3 },
];

const SELECT_CLASS =
  "h-11 w-full appearance-none rounded-md border border-input bg-card bg-[length:16px] bg-[right_0.75rem_center] bg-no-repeat py-2.5 pr-9 pl-3.5 text-base text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring md:text-body-sm bg-[url('data:image/svg+xml;charset=utf-8,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 fill=%22none%22 stroke=%22%2364748b%22 stroke-width=%222%22 stroke-linecap=%22round%22 stroke-linejoin=%22round%22 viewBox=%220 0 24 24%22%3E%3Cpath d=%22m6 9 6 6 6-6%22/%3E%3C/svg%3E')]";

export function CollectionPaymentRoster({
  rows,
  cohortCode,
  dueDate,
  collectionStatus,
}: {
  rows: CollectionPaymentRow[];
  cohortCode: string;
  dueDate: string;
  collectionStatus: CollectionStatus;
}) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"all" | PaymentStatus | "cancelled">("all");
  const dueAt = new Date(dueDate);
  const normalizedQuery = query.trim().toLocaleLowerCase("th-TH");
  const filteredRows = rows.filter((row) => {
    const matchesQuery = !normalizedQuery ||
      row.memberName.toLocaleLowerCase("th-TH").includes(normalizedQuery) ||
      row.studentId.toLocaleLowerCase("th-TH").includes(normalizedQuery);
    const displayStatus = collectionStatus === "cancelled"
      ? "cancelled"
      : getDisplayPaymentStatus(row.status, dueAt);
    return matchesQuery && (status === "all" || status === displayStatus);
  });
  const hasFilters = Boolean(normalizedQuery || status !== "all");

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 sm:p-6">
        <div className="flex min-w-0 flex-col gap-2">
          <label htmlFor="collection-payment-search" className="text-body-sm font-medium">{messages.search}</label>
          <div className="relative">
            <SearchIcon aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-subtle-foreground" />
            <Input
              id="collection-payment-search"
              className="pl-10"
              placeholder={messages.placeholder}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <label htmlFor="collection-payment-status" className="text-body-sm font-medium">{messages.copy}</label>
          <select
            id="collection-payment-status"
            className={SELECT_CLASS}
            value={status}
            onChange={(event) => setStatus(event.target.value as typeof status)}
          >
            {STATUS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </div>
        <p role="status" aria-live="polite" data-filtered-payment-count={filteredRows.length} className="text-caption text-subtle-foreground sm:col-span-2">{messages.copy2}{filteredRows.length.toLocaleString("th-TH")}{messages.copy3}{rows.length.toLocaleString("th-TH")}{messages.entry}</p>
      </div>

      {filteredRows.length === 0 ? (
        <div className="border-t border-border p-4 sm:p-6">
          <EmptyState
            title={hasFilters ? messages.notFoundTitle : messages.title}
            description={hasFilters ? messages.description : undefined}
            action={hasFilters ? (
              <Button variant="outline" onClick={() => { setQuery(""); setStatus("all"); }}>
                <XIcon aria-hidden />{messages.action}</Button>
            ) : undefined}
          />
        </div>
      ) : (
        <>
          <div className="hidden @4xl/page:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{messages.members}</TableHead>
                  <TableHead className="text-right">{messages.copy4}</TableHead>
                  <TableHead className="text-right">{messages.copy5}</TableHead>
                  <TableHead className="text-right">{messages.copy6}</TableHead>
                  <TableHead className="text-right">{messages.copy7}</TableHead>
                  {collectionStatus !== "cancelled" && <TableHead>{messages.status}</TableHead>}
                  {collectionStatus !== "cancelled" && <TableHead className="text-right">{messages.copy8}</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredRows.map((row) => (
                  <TableRow key={row.id} data-payment-row-id={row.id}>
                    <TableCell>
                      <div className="flex flex-col">
                        <span className="font-medium">{row.memberName}</span>
                        <span className="font-mono text-caption text-subtle-foreground">{row.studentId}</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-right"><MoneyAmount satang={row.originalAmountSatang} /></TableCell>
                    <TableCell className="text-right text-success-foreground">{row.creditAppliedSatang === 0 ? "—" : <MoneyAmount satang={row.creditAppliedSatang} />}</TableCell>
                    <TableCell className="text-right text-destructive">{row.carriedDebtSatang === 0 ? "—" : <MoneyAmount satang={row.carriedDebtSatang} />}</TableCell>
                    <TableCell className="text-right"><MoneyAmount satang={row.netAmountDueSatang} /></TableCell>
                    {collectionStatus !== "cancelled" && (
                      <TableCell><PaymentStatusBadge status={row.status} dueDate={dueAt} collectionStatus={collectionStatus} /></TableCell>
                    )}
                    {collectionStatus !== "cancelled" && (
                      <TableCell className="text-right"><ManualResendButton paymentId={row.id} cohortCode={cohortCode} /></TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <RowCardList className="border-t border-border @4xl/page:hidden">
            {filteredRows.map((row) => (
              <RowCard
                key={row.id}
                data-payment-row-id={row.id}
                title={row.memberName}
                subtitle={<span className="font-mono">{row.studentId}</span>}
                status={collectionStatus === "cancelled" ? undefined : <PaymentStatusBadge status={row.status} dueDate={dueAt} collectionStatus={collectionStatus} />}
                amount={<MoneyAmount satang={row.netAmountDueSatang} />}
              >
                <dl className="grid grid-cols-2 gap-x-3 gap-y-2 border-y border-border py-3 text-body-sm">
                  <div><dt className="text-caption text-subtle-foreground">{messages.copy4}</dt><dd><MoneyAmount satang={row.originalAmountSatang} /></dd></div>
                  <div><dt className="text-caption text-subtle-foreground">{messages.copy7}</dt><dd><MoneyAmount satang={row.netAmountDueSatang} /></dd></div>
                  <div><dt className="text-caption text-subtle-foreground">{messages.copy5}</dt><dd className="text-success-foreground">{row.creditAppliedSatang === 0 ? "—" : <MoneyAmount satang={row.creditAppliedSatang} />}</dd></div>
                  <div><dt className="text-caption text-subtle-foreground">{messages.copy6}</dt><dd className="text-destructive">{row.carriedDebtSatang === 0 ? "—" : <MoneyAmount satang={row.carriedDebtSatang} />}</dd></div>
                </dl>
                {collectionStatus !== "cancelled" && <ManualResendButton paymentId={row.id} cohortCode={cohortCode} />}
              </RowCard>
            ))}
          </RowCardList>
        </>
      )}
    </div>
  );
}
