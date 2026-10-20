import Link from "next/link";
import { useId } from "react";
import { CheckCircle2Icon, ChevronRightIcon } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { CohortMonogram } from "@/components/admin-ui/cohort-monogram";
import type { AdminScope } from "@/components/admin-ui/scope";
import { cn } from "@/lib/utils";

export type WorkQueueItem = {
  href: string;
  icon: LucideIcon;
  label: string;
  description?: string;
  count: number;
  tone: "attention" | "urgent" | "neutral";
  scope?: AdminScope;
};

const itemTone = {
  attention: {
    icon: "bg-warning/[0.15] text-warning-foreground",
    count: "text-warning-foreground",
  },
  urgent: {
    icon: "bg-destructive/[0.10] text-destructive-hover",
    count: "text-destructive-hover",
  },
  neutral: { icon: "bg-secondary text-muted-foreground", count: "text-foreground" },
} as const;

export function WorkQueue({
  title,
  items,
  emptyTitle,
  emptyDescription,
  elevated = false,
  persistItems = false,
  className,
}: {
  title: string;
  items: WorkQueueItem[];
  emptyTitle: string;
  emptyDescription: string;
  elevated?: boolean;
  persistItems?: boolean;
  className?: string;
}) {
  const hasWork = items.some((item) => item.count > 0);
  const showItems = hasWork || persistItems;
  const headingId = `work-queue-${useId()}`;

  return (
    <section
      aria-labelledby={headingId}
      className={cn("overflow-hidden rounded-md bg-card", elevated ? "shadow-md" : "border border-border", className)}
    >
      <div className="flex min-h-14 items-center border-b border-border px-4 py-3 sm:px-6">
        <h2 id={headingId} className="font-heading text-h3 text-foreground">{title}</h2>
      </div>
      {showItems ? (
        <ul className="divide-y divide-border">
          {!hasWork && persistItems && (
            <li>
              <div className="flex min-h-16 items-center gap-3 px-4 py-4 sm:px-6">
                <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-md bg-success/[0.12] text-success-foreground">
                  <CheckCircle2Icon className="size-5" />
                </span>
                <span>
                  <span className="block text-body-sm font-medium text-success-foreground">{emptyTitle}</span>
                  <span className="mt-0.5 block text-caption text-subtle-foreground">{emptyDescription}</span>
                </span>
              </div>
            </li>
          )}
          {items.map((item) => {
            const Icon = item.icon;
            const tone = itemTone[item.tone];
            const emphasize = item.count > 0 && item.tone !== "neutral";

            return (
              <li key={`${item.href}:${item.label}`}>
                <Link
                  href={item.href}
                  aria-label={`${item.label}${item.description ? ` ${item.description}` : ""} ${item.count.toLocaleString("th-TH")} รายการ`}
                  className="group flex min-h-16 min-w-0 items-center gap-3 px-4 py-3 outline-none transition-colors duration-150 hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring/25 sm:px-6"
                >
                  {item.scope?.kind === "cohort" ? (
                    <CohortMonogram code={item.scope.cohortCode} status={item.scope.status} size="md" className="size-10" />
                  ) : (
                    <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-md", emphasize ? tone.icon : "bg-secondary text-muted-foreground")}>
                      <Icon aria-hidden className="size-[18px]" />
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="flex min-w-0 items-center gap-2">
                      {item.scope?.kind === "cohort" && <Icon aria-hidden className="size-4 shrink-0 text-subtle-foreground" />}
                      <span className="truncate text-body-sm font-medium text-foreground">{item.label}</span>
                    </span>
                    {item.description && <span className="mt-0.5 block truncate text-caption text-subtle-foreground">{item.description}</span>}
                  </span>
                  <span className={cn("shrink-0 font-money text-h3 tabular-nums", emphasize ? tone.count : "text-muted-foreground")} aria-hidden="true">
                    {item.count.toLocaleString("th-TH")}
                  </span>
                  <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-subtle-foreground transition-transform group-hover:translate-x-0.5" />
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="flex min-h-16 items-center gap-3 px-4 py-4 sm:px-6">
          <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-md bg-success/[0.12] text-success-foreground">
            <CheckCircle2Icon className="size-5" />
          </span>
          <span>
            <span className="block text-body-sm font-medium text-success-foreground">{emptyTitle}</span>
            <span className="mt-0.5 block text-caption text-subtle-foreground">{emptyDescription}</span>
          </span>
        </div>
      )}
    </section>
  );
}
