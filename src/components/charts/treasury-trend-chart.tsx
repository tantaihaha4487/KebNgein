"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { BarChart3Icon, TrendingUpIcon } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer, ChartLegendContent, ChartTooltipContent } from "@/components/ui/chart";
import { EmptyState } from "@/components/ui/empty-state";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatBahtWithUnit } from "@/lib/validation/amount";
import type { TreasuryMonthPoint } from "@/lib/reports/finance-chart-types";
import { ChartDataTable, ChartFigure } from "./chart-a11y";
import { formatBahtTick, formatThaiMonth, useChartAnimation } from "./chart-utils";

const chartConfig = {
  balance: { label: "ยอดคงเหลือ", color: "var(--chart-1)" },
  income: { label: "รายรับไม่รวมยอดยกมา", color: "var(--success)" },
  expense: { label: "รายจ่าย", color: "var(--destructive)" },
};

export function TreasuryTrendChart({ points, showDescription = true }: { points: TreasuryMonthPoint[]; showDescription?: boolean }) {
  const animation = useChartAnimation();
  const lastPoint = points.at(-1);
  const tableRows = points.map((point) => [
    formatThaiMonth(point.month),
    formatBahtWithUnit(point.balanceSatang),
    formatBahtWithUnit(point.incomeSatang),
    formatBahtWithUnit(point.expenseSatang),
  ]);

  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle>แนวโน้มเงินกองกลาง</CardTitle>
        {showDescription && <CardDescription>ยอดคงเหลือรวมยอดยกมา พร้อมรายรับใหม่และรายจ่ายรายเดือน</CardDescription>}
      </CardHeader>
      <CardContent className="grid gap-4">
        <Tabs defaultValue="balance">
          <TabsList variant="line" className="h-auto w-full">
            <TabsTrigger value="balance" className="min-h-11 text-caption sm:text-body-sm">
              ยอดคงเหลือ
            </TabsTrigger>
            <TabsTrigger value="flows" className="min-h-11 text-caption sm:text-body-sm">
              รายรับใหม่-รายจ่าย
            </TabsTrigger>
          </TabsList>
          <TabsContent value="balance" className="mt-3">
            {points.length === 0 ? (
              <EmptyState
                icon={TrendingUpIcon}
                title="ยังไม่มีข้อมูลรายเดือน"
                description={showDescription ? "เมื่อมียอดเงินกองกลาง ระบบจะแสดงแนวโน้มที่นี่" : undefined}
                className="py-8"
              />
            ) : (
              <ChartFigure
                label={
                  "ยอดคงเหลือ " +
                  points.length +
                  " เดือน ยอดล่าสุด " +
                  formatBahtWithUnit(lastPoint?.balanceSatang ?? 0)
                }
              >
                <ChartContainer config={chartConfig} className="h-64 w-full aspect-auto">
                  <AreaChart data={points} margin={{ left: 8, right: 12, top: 8, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke="var(--border)" />
                    <XAxis
                      dataKey="month"
                      tickFormatter={(value) => formatThaiMonth(String(value))}
                      tickLine={false}
                      axisLine={false}
                      minTickGap={12}
                    />
                    <YAxis
                      tickFormatter={(value) => formatBahtTick(Number(value))}
                      tickLine={false}
                      axisLine={false}
                      width={54}
                    />
                    <Tooltip
                      cursor={false}
                      labelFormatter={(value) => formatThaiMonth(String(value))}
                      content={
                        <ChartTooltipContent
                          formatter={(value) => (
                            <span className="flex items-center justify-between gap-4">
                              <span className="text-muted-foreground">ยอดคงเหลือ</span>
                              <span className="font-money font-medium text-foreground">
                                {formatBahtWithUnit(Number(value))}
                              </span>
                            </span>
                          )}
                        />
                      }
                    />
                    <Area
                      dataKey="balanceSatang"
                      name="balance"
                      type="linear"
                      stroke="var(--color-balance)"
                      fill="var(--color-balance)"
                      fillOpacity={0.12}
                      strokeWidth={2}
                      dot={false}
                      activeDot={{ r: 4 }}
                      {...animation}
                    />
                    <ReferenceLine y={0} stroke="var(--border)" />
                  </AreaChart>
                </ChartContainer>
              </ChartFigure>
            )}
          </TabsContent>
          <TabsContent value="flows" className="mt-3">
            {points.length === 0 ? (
              <EmptyState
                icon={BarChart3Icon}
                title="ยังไม่มีข้อมูลรายเดือน"
                description={showDescription ? "เมื่อมีรายรับหรือรายจ่าย ระบบจะแสดงรายการที่นี่" : undefined}
                className="py-8"
              />
            ) : (
              <ChartFigure label={"รายรับไม่รวมยอดยกมาและรายจ่าย " + points.length + " เดือน"}>
                <ChartContainer config={chartConfig} className="h-64 w-full aspect-auto">
                  <BarChart data={points} margin={{ left: 8, right: 12, top: 8, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke="var(--border)" />
                    <XAxis
                      dataKey="month"
                      tickFormatter={(value) => formatThaiMonth(String(value))}
                      tickLine={false}
                      axisLine={false}
                      minTickGap={12}
                    />
                    <YAxis
                      tickFormatter={(value) => formatBahtTick(Number(value))}
                      tickLine={false}
                      axisLine={false}
                      width={54}
                    />
                    <Tooltip
                      cursor={{ fill: "var(--muted)", opacity: 0.55 }}
                      labelFormatter={(value) => formatThaiMonth(String(value))}
                      content={
                        <ChartTooltipContent
                          formatter={(value, name) => (
                            <span className="flex items-center justify-between gap-4">
                              <span className="text-muted-foreground">
                                {chartConfig[String(name) as "income" | "expense"]?.label ?? String(name)}
                              </span>
                              <span className="font-money font-medium text-foreground">
                                {formatBahtWithUnit(Number(value))}
                              </span>
                            </span>
                          )}
                        />
                      }
                    />
                    <Legend
                      verticalAlign="top"
                      content={<ChartLegendContent className="flex-wrap gap-x-4 text-caption" />}
                    />
                    <Bar
                      dataKey="incomeSatang"
                      name="income"
                      fill="var(--color-income)"
                      radius={[4, 4, 0, 0]}
                      {...animation}
                    />
                    <Bar
                      dataKey="expenseSatang"
                      name="expense"
                      fill="var(--color-expense)"
                      radius={[4, 4, 0, 0]}
                      {...animation}
                    />
                  </BarChart>
                </ChartContainer>
              </ChartFigure>
            )}
          </TabsContent>
        </Tabs>
        <ChartDataTable
          caption="ยอดเงินกองกลางแยกตามเดือน (ยอดคงเหลือรวมยอดยกมา; รายรับไม่รวมยอดยกมา)"
          headers={["เดือน", "ยอดคงเหลือ", "รายรับไม่รวมยอดยกมา", "รายจ่าย"]}
          rows={tableRows}
        />
      </CardContent>
    </Card>
  );
}
