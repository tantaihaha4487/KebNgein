"use client";

import { Area, AreaChart, CartesianGrid, ReferenceLine, Tooltip, XAxis, YAxis } from "recharts";
import { Clock3Icon } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer, ChartTooltipContent } from "@/components/ui/chart";
import { EmptyState } from "@/components/ui/empty-state";
import type { CollectionChartData, PaymentStatusCounts } from "@/lib/reports/finance-chart-types";
import { formatBahtWithUnit } from "@/lib/validation/amount";
import { ChartDataTable, ChartFigure } from "./chart-a11y";
import { formatBahtTick, formatThaiDay, useChartAnimation } from "./chart-utils";

const statusMeta = [
  { key: "paid", label: "จ่ายแล้ว", color: "var(--success)" },
  { key: "paid_by_credit", label: "จ่ายด้วยเครดิต", color: "var(--success-foreground)" },
  { key: "pending_review", label: "รอตรวจสอบ", color: "var(--warning)" },
  { key: "unpaid", label: "ยังไม่จ่าย", color: "var(--muted-foreground)" },
  { key: "rejected", label: "ถูกปฏิเสธ", color: "var(--destructive)" },
  { key: "overdue", label: "เกินกำหนด", color: "var(--destructive-hover)" },
] as const;

const START_KEY = "start";
const NOW_KEY = "now";
const formatTimelineTick = (value: unknown) =>
  String(value) === START_KEY ? "เริ่มเก็บ" : String(value) === NOW_KEY ? "ตอนนี้" : formatThaiDay(String(value));

const chartConfig = {
  cumulative: { label: "ยอดชำระสะสม", color: "var(--chart-1)" },
};

function PaymentStatusBar({ counts }: { counts: PaymentStatusCounts }) {
  const total = statusMeta.reduce((sum, status) => sum + counts[status.key], 0);

  return (
    <div className="grid gap-2">
      <div aria-hidden className="flex h-3 overflow-hidden rounded-full bg-muted">
        {total > 0 &&
          statusMeta.map((status) => {
            const count = counts[status.key];
            if (count <= 0) return null;

            return (
              <span
                key={status.key}
                className="h-full"
                style={{
                  width: ((count / total) * 100) + "%",
                  backgroundColor: status.color,
                }}
              />
            );
          })}
      </div>
      <ul aria-label="จำนวนตามสถานะการชำระ" className="grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-3">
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
  );
}

export function CollectionPaymentTimeline({ data }: { data: CollectionChartData }) {
  const animation = useChartAnimation();
  const statusTotal = statusMeta.reduce((sum, status) => sum + data.statusCounts[status.key], 0);
  const statusSummary = statusMeta
    .map((status) => status.label + " " + data.statusCounts[status.key].toLocaleString("th-TH") + " ราย")
    .join(", ");
  const hasTimeline = data.timeline.length > 0;
  // Bracket the payment days with a zero "start" and a "now" carrying the latest total, so a
  // step series has width on both sides — a collection paid on one day still reads as a step
  // up from nothing instead of a lone dot on the right edge.
  const latestPaid = data.timeline.at(-1)?.cumulativePaidSatang ?? 0;
  const plotted = [
    { date: START_KEY, cumulativePaidSatang: 0 },
    ...data.timeline,
    { date: NOW_KEY, cumulativePaidSatang: latestPaid },
  ];
  const hasData = hasTimeline || statusTotal > 0;
  const maxValue = Math.max(
    1,
    data.targetSatang,
    ...data.timeline.map((point) => point.cumulativePaidSatang),
  );
  const tableRows = [
    ...(data.collectionStatus === "cancelled"
      ? []
      : [["เป้าหมาย", "ยอดเป้าหมาย", formatBahtWithUnit(data.targetSatang)]]),
    ...(data.collectionStatus === "cancelled"
      ? []
      : data.timeline.map((point) => [
          "ยอดชำระสะสม",
          formatThaiDay(point.date),
          formatBahtWithUnit(point.cumulativePaidSatang),
        ])),
    ...statusMeta.map((status) => [
      "สถานะการชำระ",
      status.label,
      data.statusCounts[status.key].toLocaleString("th-TH") + " ราย",
    ]),
  ];

  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle>การชำระเงินตามเวลา</CardTitle>
        <CardDescription>ยอดชำระสะสมรายวันและจำนวนตามสถานะ</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {data.collectionStatus === "cancelled" ? (
          <ChartFigure label={"รายการยกเลิกแล้ว. " + statusSummary}>
            <div className="grid gap-2">
              <PaymentStatusBar counts={data.statusCounts} />
              <p className="text-body-sm font-medium text-muted-foreground">
                ยกเลิกแล้ว · {statusTotal.toLocaleString("th-TH")} รายการ
              </p>
            </div>
          </ChartFigure>
        ) : hasData ? (
          <ChartFigure
            label={
              "ยอดชำระสะสม " +
              (data.timeline.length > 0
                ? formatBahtWithUnit(data.timeline[data.timeline.length - 1].cumulativePaidSatang)
                : "ยังไม่มีรายการรับชำระ") +
              ". " +
              statusSummary
            }
          >
            {hasTimeline ? (
              <div className="grid gap-3">
                <ChartContainer config={chartConfig} className="h-64 w-full aspect-auto">
                  <AreaChart
                    data={plotted}
                    margin={{ left: 8, right: 24, top: 8, bottom: 0 }}
                  >
                    <CartesianGrid vertical={false} stroke="var(--border)" />
                    <XAxis
                      dataKey="date"
                      tickFormatter={formatTimelineTick}
                      tickLine={false}
                      axisLine={false}
                      minTickGap={12}
                    />
                    <YAxis
                      domain={[0, maxValue]}
                      tickFormatter={(value) => formatBahtTick(Number(value))}
                      tickLine={false}
                      axisLine={false}
                      width={54}
                    />
                    <Tooltip
                      cursor={false}
                      labelFormatter={formatTimelineTick}
                      content={
                        <ChartTooltipContent
                          formatter={(value) => (
                            <span className="flex items-center justify-between gap-4">
                              <span className="text-muted-foreground">ยอดชำระสะสม</span>
                              <span className="font-money font-medium text-foreground">
                                {formatBahtWithUnit(Number(value))}
                              </span>
                            </span>
                          )}
                        />
                      }
                    />
                    <ReferenceLine
                      y={data.targetSatang}
                      stroke="var(--chart-3)"
                      strokeDasharray="5 5"
                    />
                    <Area
                      dataKey="cumulativePaidSatang"
                      name="cumulative"
                      type="stepAfter"
                      stroke="var(--color-cumulative)"
                      fill="var(--color-cumulative)"
                      fillOpacity={0.12}
                      strokeWidth={2}
                      dot={false}
                      activeDot={{ r: 4 }}
                      {...animation}
                    />
                  </AreaChart>
                </ChartContainer>
                <p className="text-caption text-subtle-foreground">
                  เส้นประแสดงยอดเป้าหมาย {formatBahtWithUnit(data.targetSatang)}
                </p>
              </div>
            ) : (
              <EmptyState
                icon={Clock3Icon}
                title="ยังไม่มีรายการชำระตามวัน"
                description="เมื่อมีการชำระเงิน ยอดสะสมรายวันจะแสดงที่นี่"
                className="py-6"
              />
            )}
            <div className="grid gap-2">
              <p className="text-caption font-medium text-foreground">สถานะการชำระ</p>
              <PaymentStatusBar counts={data.statusCounts} />
            </div>
          </ChartFigure>
        ) : (
          <EmptyState
            icon={Clock3Icon}
            title="ยังไม่มีข้อมูลการชำระ"
            description="เมื่อมีรายการชำระแล้ว เส้นเวลาและสถานะจะแสดงที่นี่"
            className="py-8"
          />
        )}
        <ChartDataTable
          caption="ยอดชำระสะสมและจำนวนตามสถานะ"
          headers={["รายการ", "วันหรือสถานะ", "จำนวน"]}
          rows={tableRows}
        />
      </CardContent>
    </Card>
  );
}
