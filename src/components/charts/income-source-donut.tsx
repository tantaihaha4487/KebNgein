"use client";

import { Pie, PieChart, Tooltip } from "recharts";
import { CircleDollarSignIcon } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer, ChartTooltipContent } from "@/components/ui/chart";
import { EmptyState } from "@/components/ui/empty-state";
import { MoneyAmount } from "@/components/ui/money-amount";
import { formatBahtWithUnit } from "@/lib/validation/amount";
import type { IncomeSourceBreakdown } from "@/lib/reports/finance-chart-types";
import { ChartDataTable, ChartFigure } from "./chart-a11y";
import { useChartAnimation } from "./chart-utils";

const sourceConfig = {
  opening: { label: "ยอดยกมา", color: "var(--chart-1)" },
  collected: { label: "เงินที่รับจากสมาชิก", color: "var(--chart-2)" },
  manual: { label: "รายรับที่บันทึกเอง", color: "var(--chart-3)" },
};

const sources = [
  { key: "opening", label: "ยอดยกมา", color: "var(--chart-1)" },
  { key: "collected", label: "เงินที่รับจากสมาชิก", color: "var(--chart-2)" },
  { key: "manual", label: "รายรับที่บันทึกเอง", color: "var(--chart-3)" },
] as const;

export function IncomeSourceDonut({ breakdown, showDescription = true }: { breakdown: IncomeSourceBreakdown; showDescription?: boolean }) {
  const animation = useChartAnimation();
  const values = {
    opening: Math.max(0, breakdown.openingBalanceSatang),
    collected: Math.max(0, breakdown.collectedSatang),
    manual: Math.max(0, breakdown.manualIncomeSatang),
  };
  const data = sources
    .filter((source) => values[source.key] > 0)
    .map((source) => ({
      source: source.key,
      value: values[source.key],
      fill: source.color,
    }));
  const plottedTotal = data.reduce((sum, item) => sum + item.value, 0);
  const hasNegativeOpening = breakdown.openingBalanceSatang < 0;

  return (
    <Card className="h-full min-w-0">
      <CardHeader>
        <CardTitle>ยอดยกมาและรายรับใหม่</CardTitle>
        {showDescription && <CardDescription>แยกยอดยกมา รายรับจากสมาชิก และรายรับที่บันทึกเอง</CardDescription>}
      </CardHeader>
      <CardContent className="@container grid gap-4">
        <ChartFigure
          label={
            "ยอดยกมาและรายรับใหม่ รวมยอดในวงแหวน " +
            formatBahtWithUnit(plottedTotal) +
            (hasNegativeOpening
              ? " และมียอดยกมาติดลบ " + formatBahtWithUnit(breakdown.openingBalanceSatang)
              : "")
          }
        >
          {plottedTotal > 0 ? (
            <div className="grid items-center gap-4 @xl:grid-cols-[minmax(14rem,0.9fr)_minmax(0,1.1fr)]">
              <div className="relative mx-auto w-full max-w-64">
                <ChartContainer
                  config={sourceConfig}
                  className="h-56 w-full aspect-auto"
                >
                  <PieChart>
                    <Tooltip
                      content={
                        <ChartTooltipContent
                          nameKey="source"
                          formatter={(value, name) => (
                            <span className="flex items-center justify-between gap-4">
                              <span className="text-muted-foreground">
                                {sourceConfig[String(name) as keyof typeof sourceConfig]?.label ?? String(name)}
                              </span>
                              <span className="font-money font-medium text-foreground">
                                {formatBahtWithUnit(Number(value))}
                              </span>
                            </span>
                          )}
                        />
                      }
                    />
                    <Pie
                      data={data}
                      dataKey="value"
                      nameKey="source"
                      innerRadius={62}
                      outerRadius={86}
                      paddingAngle={2}
                      strokeWidth={0}
                      {...animation}
                    />
                  </PieChart>
                </ChartContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-caption text-subtle-foreground">ยอดในวงแหวน</span>
                  <MoneyAmount satang={plottedTotal} className="text-body-sm font-medium" />
                </div>
              </div>
              <ul className="grid gap-3">
                {sources.map((source) => (
                  <li key={source.key} className="flex min-w-0 items-start gap-2">
                    <span
                      aria-hidden
                      className="mt-1.5 size-2.5 shrink-0 rounded-sm"
                      style={{ backgroundColor: source.color }}
                    />
                    <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                      <span className="text-body-sm text-muted-foreground">{source.label}</span>
                      <MoneyAmount
                        satang={values[source.key]}
                        className="text-body-sm font-medium"
                      />
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <EmptyState
              icon={CircleDollarSignIcon}
              title="ยังไม่มีรายรับให้แสดง"
              description={showDescription ? "เมื่อมียอดรายรับ ระบบจะแสดงสัดส่วนที่มาที่นี่" : undefined}
              className="py-8"
            />
          )}
        </ChartFigure>
        {hasNegativeOpening && (
          <p className="rounded-md bg-destructive/[0.08] px-3 py-2 text-body-sm text-destructive-hover">
            ยอดยกมาติดลบ {formatBahtWithUnit(breakdown.openingBalanceSatang)} จึงไม่นับเป็นชิ้นในวงแหวน
          </p>
        )}
        <ChartDataTable
          caption="ยอดยกมาและรายรับใหม่ แยกตามที่มา"
          headers={["ที่มา", "จำนวนเงิน"]}
          rows={[
            ["ยอดยกมา", formatBahtWithUnit(breakdown.openingBalanceSatang)],
            ["เงินที่รับจากสมาชิก", formatBahtWithUnit(breakdown.collectedSatang)],
            ["รายรับที่บันทึกเอง", formatBahtWithUnit(breakdown.manualIncomeSatang)],
            ["รวมในวงแหวน", formatBahtWithUnit(plottedTotal)],
          ]}
        />
      </CardContent>
    </Card>
  );
}
