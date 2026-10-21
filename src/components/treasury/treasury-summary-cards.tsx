import {
  ArrowDownLeftIcon,
  ArrowUpRightIcon,
  LandmarkIcon,
  WalletCardsIcon,
  WalletIcon,
} from "lucide-react";
import { AnimatedNumber } from "@/components/motion/animated-number";
import { MoneyAmount } from "@/components/ui/money-amount";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { TreasurySummary } from "@/lib/treasury/summary";
import { cn } from "@/lib/utils";

export function TreasurySummaryCards({ summary }: { summary: TreasurySummary }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 @4xl/page:grid-cols-[minmax(0,1.15fr)_minmax(18rem,0.85fr)]">
        <Card variant="elevated" className="h-full">
          <CardHeader className="gap-4">
            <div className="flex items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-primary-soft text-primary-soft-foreground">
                <LandmarkIcon className="size-5" aria-hidden />
              </span>
              <div className="flex min-w-0 flex-col gap-1">
                <CardTitle>ยอดเงินกลาง</CardTitle>
                <CardDescription>เงินกองกลางที่คำนวณจากยอดยกมา รายรับ และรายจ่ายที่นับรวมในยอดปัจจุบัน</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col justify-end gap-5">
            <div className="flex flex-col gap-1">
              <span className="text-caption text-subtle-foreground">ยอดคงเหลือสุทธิ</span>
              <AnimatedNumber
                satang={summary.centralBalanceSatang}
                className={cn(
                  "text-h1 sm:text-display",
                  summary.centralBalanceSatang < 0 ? "text-destructive" : "text-foreground"
                )}
              />
            </div>
            <div className="grid grid-cols-2 gap-3 border-t border-border pt-4">
              <MiniTotal label="รายรับที่มีผล" satang={summary.totalIncomeSatang} tone="success" />
              <MiniTotal label="รายจ่ายที่มีผล" satang={summary.totalExpenseSatang} tone="destructive" />
            </div>
          </CardContent>
        </Card>

        <div className="grid gap-4 @4xl/page:grid-cols-1 sm:grid-cols-2">
          <SummaryCard
            title="รายรับทั้งหมด"
            description="รวมยอดยกมา เงินที่จ่ายจริง และรายรับที่บันทึกเอง"
            amountSatang={summary.totalIncomeSatang}
            icon={ArrowUpRightIcon}
            tone="success"
          />
          <SummaryCard
            title="รายจ่ายทั้งหมด"
            description="รวมเฉพาะรายจ่ายที่นับรวมในยอดปัจจุบัน"
            amountSatang={summary.totalExpenseSatang}
            icon={ArrowDownLeftIcon}
            tone="destructive"
          />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 @4xl/page:grid-cols-3">
        <SummaryCard
          title="เงินที่รับจากสมาชิก"
          description="ยอดชำระที่อนุมัติแล้วเท่านั้น"
          amountSatang={summary.collectedSatang}
          icon={WalletCardsIcon}
          tone="info"
        />
        <SummaryCard
          title="รายรับที่บันทึกเอง"
          description="รายรับที่บันทึกเองและนับรวมในยอดปัจจุบัน"
          amountSatang={summary.manualIncomeSatang}
          icon={ArrowUpRightIcon}
          tone="success"
        />
        <SummaryCard
          title="ยอดยกมา"
          description="ยอดเริ่มต้นจากการตั้งค่าระบบ"
          amountSatang={summary.openingBalanceSatang}
          icon={WalletIcon}
          tone="info"
        />
      </div>
    </div>
  );
}

function MiniTotal({
  label,
  satang,
  tone,
}: {
  label: string;
  satang: number;
  tone: "success" | "destructive";
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-caption text-subtle-foreground">{label}</span>
      <MoneyAmount
        satang={satang}
        className={cn(
          "text-body-sm font-medium",
          tone === "success" ? "text-success-foreground" : "text-destructive"
        )}
      />
    </div>
  );
}

function SummaryCard({
  title,
  description,
  amountSatang,
  icon: Icon,
  tone,
}: {
  title: string;
  description: string;
  amountSatang: number;
  icon: typeof WalletIcon;
  tone: "success" | "destructive" | "info";
}) {
  return (
    <Card className="h-full">
      <CardHeader className="flex flex-row items-start gap-3">
        <span
          className={cn(
            "flex size-9 shrink-0 items-center justify-center rounded-md",
            tone === "success" && "bg-success/[0.12] text-success-foreground",
            tone === "destructive" && "bg-destructive/[0.08] text-destructive-hover",
            tone === "info" && "bg-info/[0.12] text-info-foreground"
          )}
        >
          <Icon className="size-4" aria-hidden />
        </span>
        <div className="flex min-w-0 flex-col gap-1">
          <CardTitle className="text-h4">{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </div>
      </CardHeader>
      <CardContent className="mt-auto pt-1 text-right">
        <MoneyAmount
          satang={amountSatang}
          className={cn(
            "text-h2",
            tone === "success" && "text-success-foreground",
            tone === "destructive" && "text-destructive",
            tone === "info" && "text-info-foreground"
          )}
        />
      </CardContent>
    </Card>
  );
}
