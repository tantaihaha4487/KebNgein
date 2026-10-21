import Link from "next/link";
import { cn } from "@/lib/utils";

export function RowCardList({ children, className, ...props }: React.ComponentProps<"div">) {
  return (
    <div className={cn("divide-y divide-border", className)} {...props}>
      {children}
    </div>
  );
}

export function RowCard({
  href,
  title,
  subtitle,
  status,
  amount,
  children,
  className,
  "data-payment-row-id": paymentRowId,
}: {
  href?: string;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  status?: React.ReactNode;
  amount?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
  "data-payment-row-id"?: string;
}) {
  return (
    <article data-slot="row-card" data-payment-row-id={paymentRowId} className={cn("relative min-w-0 px-4 py-3", className)}>
      <div className="flex min-w-0 items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="text-body-sm font-medium text-foreground">
            {href ? (
              <Link href={href} className="inline-flex min-h-11 items-center rounded-sm outline-none after:absolute after:inset-0 focus-visible:after:ring-3 focus-visible:after:ring-ring/25">
                {title}
              </Link>
            ) : title}
          </h3>
          {subtitle && <div className="mt-1 text-caption text-subtle-foreground">{subtitle}</div>}
        </div>
        {status && <div className="relative z-10 shrink-0">{status}</div>}
      </div>
      {amount && <div className="mt-2 text-right font-money text-body-sm text-foreground">{amount}</div>}
      {children && <div className="relative z-10 mt-3">{children}</div>}
    </article>
  );
}
