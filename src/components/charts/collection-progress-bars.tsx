"use client";

import Link from "next/link";
import { ChartNoAxesColumnIncreasingIcon } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import type { CollectionProgressRow } from "@/lib/reports/finance-chart-types";
import { formatBahtWithUnit } from "@/lib/validation/amount";
import { ChartDataTable, ChartFigure } from "./chart-a11y";
import { formatThaiDay } from "./chart-utils";

const progressSegments = [
  { key: "paidSatang", label: "จ่ายแล้ว", color: "var(--success)" },
  { key: "pendingReviewSatang", label: "รอตรวจสอบ", color: "var(--warning)" },
  { key: "outstandingSatang", label: "ค้างชำระ", color: "var(--muted-foreground)" },
  { key: "overdueSatang", label: "เกินกำหนด", color: "var(--destructive)" },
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
        <CardTitle>ความคืบหน้าการเก็บเงิน</CardTitle>
        <CardDescription>ยอดของแต่ละรายการ แบ่งตามสถานะการชำระ</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {rows.length === 0 ? (
          <EmptyState
            icon={ChartNoAxesColumnIncreasingIcon}
            title="ยังไม่มีรายการเรียกเก็บเงิน"
            description="เมื่อสร้างรายการเรียกเก็บเงินแล้ว ความคืบหน้าจะแสดงที่นี่"
            className="py-8"
          />
        ) : (
          <ChartFigure
            interactive
            label={"ความคืบหน้าการเก็บเงิน " + rows.length + " รายการ แตะชื่อเพื่อดูรายละเอียด"}
          >
            <ul className="grid gap-3">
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
                const visibleLabel =
                  row.title +
                  " ครบกำหนด " +
                  formatThaiDay(row.dueDate) +
                  " จ่ายแล้ว " +
                  formatBahtWithUnit(amounts.paidSatang) +
                  " / " +
                  formatBahtWithUnit(total);

                return (
                  <li key={row.id}>
                    <Link
                      href={basePath.replace(/\/$/, "") + "/" + row.id}
                      aria-label={visibleLabel + (additionalSummary ? ". " + additionalSummary : "")}
                      className="block min-h-11 rounded-md p-2 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/25"
                    >
                      <span className="flex min-w-0 items-baseline justify-between gap-2">
                        <span title={row.title} className="min-w-0 truncate text-body-sm font-medium text-foreground">
                          {row.title}
                        </span>
                        <span className="shrink-0 text-caption text-subtle-foreground">
                          ครบกำหนด {formatThaiDay(row.dueDate)}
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
                        <span>จ่ายแล้ว</span>
                        <span className="font-money font-medium text-foreground">
                          {formatBahtWithUnit(amounts.paidSatang)} / {formatBahtWithUnit(total)}
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
            <ul aria-label="คำอธิบายสีสถานะ" className="grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-4">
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
          caption="ความคืบหน้าการชำระเงินแต่ละรายการ"
          headers={["รายการ", "ครบกำหนด", "จ่ายแล้ว", "รอตรวจสอบ", "ค้างชำระ", "เกินกำหนด"]}
          rows={tableRows}
        />
      </CardContent>
    </Card>
  );
}
