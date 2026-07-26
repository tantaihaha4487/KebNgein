import { ArrowDownLeftIcon, ArrowUpRightIcon, WalletIcon } from "lucide-react";
import { AnimatedNumber } from "@/components/motion/animated-number";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatBahtWithUnit } from "@/lib/validation/amount";
import type { TreasurySummary } from "@/lib/treasury/summary";
import { cn } from "@/lib/utils";

export function TreasurySummaryCards({ summary }: { summary: TreasurySummary }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <Card variant="elevated" className="sm:col-span-2 lg:col-span-1">
        <CardHeader>
          <CardTitle>ยอดเงินกลาง</CardTitle>
          <CardDescription>เงินกองกลางที่คำนวณจากยอดยกมา รายรับ และรายจ่ายที่ยังมีผล</CardDescription>
        </CardHeader>
        <CardContent>
          <AnimatedNumber
            satang={summary.centralBalanceSatang}
            className={cn(
              "text-display",
              summary.centralBalanceSatang < 0 ? "text-destructive" : "text-foreground"
            )}
          />
        </CardContent>
      </Card>

      <SummaryCard
        title="รายรับทั้งหมด"
        description="รวมยอดยกมา เงินที่จ่ายจริง และรายรับที่บันทึกเอง"
        amountSatang={summary.totalIncomeSatang}
        icon={ArrowUpRightIcon}
        tone="success"
      />
      <SummaryCard
        title="รายจ่ายทั้งหมด"
        description="รวมเฉพาะรายการรายจ่ายที่ยังมีผล"
        amountSatang={summary.totalExpenseSatang}
        icon={ArrowDownLeftIcon}
        tone="destructive"
      />
      <SummaryCard
        title="เงินที่รับจากสมาชิก"
        description="ยอดชำระที่อนุมัติแล้วเท่านั้น"
        amountSatang={summary.collectedSatang}
        icon={WalletIcon}
        tone="info"
      />
      <SummaryCard
        title="รายรับที่บันทึกเอง"
        description="รายรับจาก TreasuryEntry ที่ยังมีผล"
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
    <Card>
      <CardHeader>
        <CardTitle className="text-h4">{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="flex items-center gap-2">
        <Icon
          className={cn(
            "size-4 shrink-0",
            tone === "success" && "text-success-foreground",
            tone === "destructive" && "text-destructive",
            tone === "info" && "text-info-foreground"
          )}
          aria-hidden
        />
        <span
          className={cn(
            "font-money text-h3",
            tone === "success" && "text-success-foreground",
            tone === "destructive" && "text-destructive",
            tone === "info" && "text-info-foreground"
          )}
        >
          {formatBahtWithUnit(amountSatang)}
        </span>
      </CardContent>
    </Card>
  );
}
