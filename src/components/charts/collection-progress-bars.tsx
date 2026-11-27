"use client";

import { chartsCollectionProgressBarsMessages as messages } from "@/i18n/messages/th/admin/charts";


import Link from "next/link";
import { ChartNoAxesColumnIncreasingIcon } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import type { CollectionProgressRow } from "@/lib/reports/finance-chart-types";
import { formatBahtWithUnit } from "@/lib/validation/amount";
import { ChartDataTable, ChartFigure } from "./chart-a11y";
import { formatThaiDay } from "./chart-utils";

const progressSegments = [
  { key: "paidSatang", label: messages.paid, color: "var(--success)" },
  { key: "pendingReviewSatang", label: messages.pendingReview, color: "var(--warning)" },
  { key: "outstandingSatang", label: messages.unpaid, color: "var(--muted-foreground)" },
  { key: "overdueSatang", label: messages.overdue, color: "var(--destructive)" },
] as const;

export function CollectionProgressBars({
  rows,
  basePath,
}: {
  rows: CollectionProgressRow[];
  basePath: string;
}) {
  const tableRows = rows.map((row) => [
    row.title,
    formatThaiDay(row.dueDate),
    formatBahtWithUnit(row.paidSatang),
    formatBahtWithUnit(row.pendingReviewSatang),
    formatBahtWithUnit(row.outstandingSatang),
    formatBahtWithUnit(row.overdueSatang),
  ]);

  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle>{messages.copy}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        {rows.length === 0 ? (
          <EmptyState
            icon={ChartNoAxesColumnIncreasingIcon}
            title={messages.title}
            className="py-8"
          />
        ) : (
          <ChartFigure
            interactive
            label={messages.label + rows.length + messages.label2}
          >
            <ul className="grid min-w-0 gap-3">
              {rows.map((row) => {
                const amounts = {
                  paidSatang: Math.max(0, row.paidSatang),
                  pendingReviewSatang: Math.max(0, row.pendingReviewSatang),
                  outstandingSatang: Math.max(0, row.outstandingSatang),
                  overdueSatang: Math.max(0, row.overdueSatang),
                };
                const total = progressSegments.reduce(
                  (sum, segment) => sum + amounts[segment.key],
                  0,
                );
                const additionalSummary = progressSegments
                  .slice(1)
                  .map((segment) => segment.label + " " + formatBahtWithUnit(amounts[segment.key]))
                  .join(", ");
                return (
                  <li key={row.id} className="min-w-0">
                    <Link
                      href={basePath.replace(/\/$/, "") + "/" + row.id}
                      className="block min-h-11 rounded-md p-2 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring"
                    >
                      <span className="flex min-w-0 items-baseline justify-between gap-2">
                        <span title={row.title} className="min-w-0 truncate text-body-sm font-medium text-foreground">
                          {row.title}
                        </span>
                        <span className="shrink-0 text-caption text-subtle-foreground">{messages.copy2}{formatThaiDay(row.dueDate)}
                        </span>
                      </span>
                      <span
                        aria-hidden
                        className="mt-2 flex h-3 overflow-hidden rounded-full bg-muted"
                      >
                        {progressSegments.map((segment) => {
                          const amount = amounts[segment.key];
                          if (amount <= 0 || total <= 0) return null;

                          return (
                            <span
                              key={segment.key}
                              className="h-full"
                              style={{
                                width: ((amount / total) * 100) + "%",
                                backgroundColor: segment.color,
                              }}
                            />
                          );
                        })}
                      </span>
                      <span className="mt-1 flex items-baseline justify-between gap-2 text-caption text-muted-foreground">
                        <span>{messages.paid}</span>
                        <span className="font-money font-medium text-foreground">
                          {formatBahtWithUnit(amounts.paidSatang)} / {formatBahtWithUnit(total)}
                        </span>
                      </span>
                      <span className="sr-only">{additionalSummary}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
            <ul aria-label={messages.ariaLabel} className="grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-4">
              {progressSegments.map((segment) => (
                <li key={segment.key} className="flex min-w-0 items-center gap-2">
                  <span
                    aria-hidden
                    className="size-2.5 shrink-0 rounded-sm"
                    style={{ backgroundColor: segment.color }}
                  />
                  <span className="truncate text-caption text-muted-foreground">{segment.label}</span>
                </li>
              ))}
            </ul>
          </ChartFigure>
        )}
        <ChartDataTable
          caption={messages.caption}
          headers={[messages.entry, messages.headers, messages.paid, messages.pendingReview, messages.unpaid, messages.overdue]}
          rows={tableRows}
        />
      </CardContent>
    </Card>
  );
}
