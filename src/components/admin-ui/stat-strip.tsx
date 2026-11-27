import { adminUiStatStripMessages as messages } from "@/i18n/messages/th/admin/admin-ui";

import { InfoIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export type StatStripItem = {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: "neutral" | "positive" | "attention" | "urgent";
};

const toneClasses = {
  neutral: "",
  positive: "text-success-foreground",
  attention: "text-warning-foreground",
  urgent: "text-destructive-hover",
} as const;

const columnClasses = {
  2: "grid-cols-1 @2xl/page:grid-cols-2",
  3: "grid-cols-1 @2xl/page:grid-cols-3",
  4: "grid-cols-2 @2xl/page:grid-cols-4",
} as const;

export function StatStrip({
  items,
  elevated = false,
  label = messages.text,
  caption,
  columns = 4,
  className,
}: {
  items: StatStripItem[];
  elevated?: boolean;
  label?: string;
  caption?: React.ReactNode;
  columns?: 2 | 3 | 4;
  className?: string;
}) {
  return (
    <section
      aria-label={label}
      className={cn(
        "overflow-hidden rounded-md bg-border",
        elevated ? "shadow-md" : "border border-border",
        className,
      )}
    >
      <div className={cn("grid gap-px", columnClasses[columns])}>
        {items.map((item) => (
          <div key={item.label} className="min-w-0 bg-card p-4 @2xl/page:p-6">
            <p className="text-caption text-subtle-foreground">{item.label}</p>
            <div className={cn("mt-1 font-heading text-h2 tabular-nums", toneClasses[item.tone ?? "neutral"])}>
              {item.value}
            </div>
            {item.hint && <p className="mt-1 text-caption text-subtle-foreground">{item.hint}</p>}
          </div>
        ))}
      </div>
      {caption && (
        <div className="flex items-start gap-1.5 border-t border-border bg-secondary/60 px-4 py-3 text-caption text-subtle-foreground sm:px-6">
          <InfoIcon aria-hidden className="mt-0.5 size-3 shrink-0" />
          <p>{caption}</p>
        </div>
      )}
    </section>
  );
}
