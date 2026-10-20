"use client";

import { Pie, PieChart, Tooltip } from "recharts";
import { CircleCheckBigIcon } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer, ChartTooltipContent } from "@/components/ui/chart";
import { EmptyState } from "@/components/ui/empty-state";
import type { PaymentStatusCounts } from "@/lib/reports/finance-chart-types";
import { formatBahtWithUnit } from "@/lib/validation/amount";
import { ChartDataTable, ChartFigure } from "./chart-a11y";
import { useChartAnimation } from "./chart-utils";

const statusMeta = [
  { key: "paid", label: "จ่ายแล้ว", color: "var(--success)" },
  { key: "paid_by_credit", label: "จ่ายด้วยเครดิต", color: "var(--success-foreground)" },
  { key: "pending_review", label: "รอตรวจสอบ", color: "var(--warning)" },
  { key: "unpaid", label: "ยังไม่จ่าย", color: "var(--muted-foreground)" },
  { key: "rejected", label: "ถูกปฏิเสธ", color: "var(--destructive)" },
  { key: "overdue", label: "เกินกำหนด", color: "var(--destructive-hover)" },
] as const;

const donutConfig = {
  paid: { label: "ชำระแล้ว", color: "var(--success)" },
  remaining: { label: "ยอดที่เหลือ", color: "var(--muted-foreground)" },
  noTarget: { label: "ยังไม่มีเป้าหมาย", color: "var(--muted-foreground)" },
};

export function CollectionRateDonut({
  counts,
  paidSatang,
  expectedSatang,
}: {
  counts: PaymentStatusCounts;
  paidSatang: number;
  expectedSatang: number;
}) {
  const animation = useChartAnimation();
  const safePaidSatang = Math.max(0, paidSatang);
  const hasTarget = expectedSatang > 0;
  const percent = hasTarget ? Math.round((safePaidSatang / expectedSatang) * 100) : 0;
  const plottedPaid = hasTarget ? Math.min(safePaidSatang, expectedSatang) : 0;
  const remaining = hasTarget ? Math.max(0, expectedSatang - plottedPaid) : 0;
  const statusTotal = statusMeta.reduce((sum, status) => sum + counts[status.key], 0);
  const hasData = hasTarget || statusTotal > 0;
  const data = hasTarget
    ? [
        ...(plottedPaid > 0
          ? [{ series: "paid", value: plottedPaid, fill: "var(--color-paid)" }]
          : []),
        ...(remaining > 0
          ? [{ series: "remaining", value: remaining, fill: "var(--color-remaining)" }]
          : []),
      ]
    : [{ series: "noTarget", value: 1, fill: "var(--color-noTarget)" }];

  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle>อัตราการชำระ</CardTitle>
        <CardDescription>ยอดที่เก็บได้เทียบกับยอดที่คาดหวัง พร้อมจำนวนตามสถานะ</CardDescription>
      </CardHeader>
      <CardContent className="@container grid gap-4">
        <ChartFigure
          label={
            "เก็บเงินได้ " +
            percent +
            " เปอร์เซ็นต์ จาก " +
            formatBahtWithUnit(safePaidSatang) +
            " ของเป้าหมาย " +
            formatBahtWithUnit(expectedSatang)
          }
        >
          {hasData ? (
            <>
              <div className="grid items-center gap-4 @xl:grid-cols-[minmax(14rem,0.9fr)_minmax(0,1.1fr)]">
                <div className="relative mx-auto w-full max-w-64">
                  <ChartContainer config={donutConfig} className="h-56 w-full aspect-auto">
                    <PieChart>
                      <Tooltip
                        content={
                          <ChartTooltipContent
                            nameKey="series"
                            formatter={(value, name) => (
                              <span className="flex items-center justify-between gap-4">
                                <span className="text-muted-foreground">
                                  {name === "paid"
                                    ? "ชำระแล้ว"
                                    : name === "remaining"
                                      ? "ยอดที่เหลือ"
                                      : "ยังไม่มีเป้าหมาย"}
                                </span>
                                <span className="font-money font-medium text-foreground">
                                  {name === "noTarget"
                                    ? "—"
                                    : formatBahtWithUnit(Number(value))}
                                </span>
                              </span>
                            )}
                          />
                        }
                      />
                      <Pie
                        data={data}
                        dataKey="value"
                        nameKey="series"
                        innerRadius={62}
                        outerRadius={86}
                        paddingAngle={2}
                        strokeWidth={0}
                        {...animation}
                      />
                    </PieChart>
                  </ChartContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                    <span className="font-money text-display text-foreground">{percent}%</span>
                    <span className="text-caption text-subtle-foreground">เก็บได้</span>
                  </div>
                </div>
                <ul className="grid grid-cols-1 gap-x-3 gap-y-2 @sm:grid-cols-2">
                  {statusMeta.map((status) => (
                    <li key={status.key} className="flex min-w-0 items-center gap-2">
                      <span
                        aria-hidden
                        className="size-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: status.color }}
                      />
                      <span className="min-w-0 flex-1 truncate text-caption text-muted-foreground">
                        {status.label}
                      </span>
                      <span className="font-money text-caption font-medium text-foreground">
                        {counts[status.key].toLocaleString("th-TH")}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
              {!hasTarget && (
                <p className="text-caption text-subtle-foreground">
                  ยังไม่ได้กำหนดยอดเป้าหมาย จึงแสดงอัตราการชำระเป็น 0%
                </p>
              )}
            </>
          ) : (
            <EmptyState
              icon={CircleCheckBigIcon}
              title="ยังไม่มีข้อมูลการชำระ"
              description="เมื่อกำหนดยอดเป้าหมายหรือมีรายการชำระแล้ว สรุปจะแสดงที่นี่"
              className="py-8"
            />
          )}
        </ChartFigure>
        <ChartDataTable
          caption="อัตราการชำระและจำนวนตามสถานะ"
          headers={["รายการ", "จำนวน"]}
          rows={[
            ["อัตราการชำระ", percent + "%"],
            ["ยอดที่เก็บได้", formatBahtWithUnit(paidSatang)],
            ["ยอดที่คาดหวัง", formatBahtWithUnit(expectedSatang)],
            ...statusMeta.map((status) => [
              status.label,
              counts[status.key].toLocaleString("th-TH"),
            ]),
          ]}
        />
      </CardContent>
    </Card>
  );
}
