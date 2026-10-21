"use client";

import { Pie, PieChart } from "recharts";
import { CircleCheckBigIcon } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer } from "@/components/ui/chart";
import { EmptyState } from "@/components/ui/empty-state";
import { ChartDataTable, ChartFigure } from "./chart-a11y";
import { useChartAnimation } from "./chart-utils";

const donutConfig = {
  paid: { label: "ชำระแล้ว", color: "var(--success)" },
  remaining: { label: "ยอดที่เหลือ", color: "var(--muted-foreground)" },
};

export function CollectionRateDonut({
  paidSatang,
  expectedSatang,
}: {
  paidSatang: number;
  expectedSatang: number;
}) {
  const animation = useChartAnimation();
  const safePaidSatang = Math.max(0, paidSatang);
  const hasTarget = expectedSatang > 0;
  const percent = hasTarget ? Math.round((safePaidSatang / expectedSatang) * 100) : 0;
  const plottedPaid = hasTarget ? Math.min(safePaidSatang, expectedSatang) : 0;
  const remaining = hasTarget ? Math.max(0, expectedSatang - plottedPaid) : 0;
  const hasData = hasTarget;
  const data = hasTarget
    ? [
        ...(plottedPaid > 0
          ? [{ series: "paid", value: plottedPaid, fill: "var(--color-paid)" }]
          : []),
        ...(remaining > 0
          ? [{ series: "remaining", value: remaining, fill: "var(--color-remaining)" }]
          : []),
      ]
    : [];

  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle>อัตราการชำระ</CardTitle>
      </CardHeader>
      <CardContent className="@container grid gap-4">
        <ChartFigure label={`อัตราการชำระ ${percent}%`}>
          {hasData ? (
            <>
              <div className="grid items-center gap-4 @xl:grid-cols-[minmax(14rem,0.9fr)_minmax(0,1.1fr)]">
                <div className="relative mx-auto w-full max-w-64">
                  <ChartContainer config={donutConfig} className="h-56 w-full aspect-auto">
                    <PieChart>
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
              </div>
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
        <ChartDataTable caption="อัตราการชำระ" headers={["รายการ", "อัตรา"]} rows={[["อัตราการชำระ", percent + "%"]]} />
      </CardContent>
    </Card>
  );
}
