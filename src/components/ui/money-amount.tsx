import { uiMoneyAmountMessages as messages } from "@/i18n/messages/th/common/ui";

import { formatBaht } from "@/lib/validation/amount";
import { cn } from "@/lib/utils";

export function MoneyAmount({
  satang,
  showPlus = false,
  className,
  numberClassName,
  currencyClassName,
}: {
  satang: number;
  showPlus?: boolean;
  className?: string;
  numberClassName?: string;
  currencyClassName?: string;
}) {
  const sign = satang < 0 ? "-" : showPlus && satang > 0 ? "+" : "";

  return (
    <span className={cn("inline-flex items-baseline gap-1.5 whitespace-nowrap", className)}>
      {sign && <span className="font-money">{sign}</span>}
      <span className={cn("font-heading", currencyClassName)}>{messages.copy}</span>
      <span className={cn("font-money", numberClassName)}>{formatBaht(Math.abs(satang))}</span>
    </span>
  );
}
