import { treasuryTreasurySummaryCardsMessages as messages } from "@/i18n/messages/th/admin/treasury";

import {
  ArrowDownLeftIcon,
  ArrowUpRightIcon,
  LandmarkIcon,
} from "lucide-react";
import { AnimatedNumber } from "@/components/motion/animated-number";
import { MoneyAmount } from "@/components/ui/money-amount";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { TreasurySummary } from "@/lib/treasury/summary";
import { cn } from "@/lib/utils";

export function TreasurySummaryCards({ summary }: { summary: TreasurySummary }) {
  const incomeExcludingOpeningSatang = summary.collectedSatang + summary.manualIncomeSatang;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 @4xl/page:grid-cols-[minmax(0,1.15fr)_minmax(18rem,0.85fr)]">
        <Card variant="elevated" className="h-full">
          <CardHeader className="gap-4">
            <div className="flex items-center gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-primary-soft text-primary-soft-foreground">
                <LandmarkIcon className="size-5" aria-hidden />
              </span>
              <div className="flex min-w-0 flex-col gap-1">
                <CardTitle>{messages.copy}</CardTitle>
              </div>
            </div>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col justify-end gap-5">
            <div className="flex flex-col gap-1">
              <AnimatedNumber
                satang={summary.centralBalanceSatang}
                className={cn(
                  "text-h1 sm:text-display",
                  summary.centralBalanceSatang < 0 ? "text-destructive" : "text-foreground"
                )}
              />
            </div>
            <dl className="border-t border-border pt-3">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-body-sm">
                <dt className="text-subtle-foreground">{messages.copy2}</dt>
                <dd><MoneyAmount satang={summary.openingBalanceSatang} className="text-body-sm font-medium" /></dd>
              </div>
            </dl>
          </CardContent>
        </Card>

        <div className="grid gap-4 @4xl/page:grid-cols-1 sm:grid-cols-2">
          <SummaryCard
            title={messages.title}
            description={messages.description}
            amountSatang={incomeExcludingOpeningSatang}
            icon={ArrowUpRightIcon}
            tone="success"
          />
          <SummaryCard
            title={messages.title2}
            description={messages.description2}
            amountSatang={summary.totalExpenseSatang}
            icon={ArrowDownLeftIcon}
            tone="destructive"
          />
        </div>
      </div>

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
  icon: typeof ArrowUpRightIcon;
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
