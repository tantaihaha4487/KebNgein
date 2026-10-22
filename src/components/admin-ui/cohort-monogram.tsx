import { cn } from "@/lib/utils";

const sizeClasses = {
  sm: "size-6 rounded-sm text-caption",
  md: "size-10 rounded-md text-h4",
  lg: "size-12 rounded-md text-h3",
} as const;

export function CohortMonogram({
  code,
  status = "active",
  size = "md",
  className,
}: {
  code: string;
  status?: "active" | "archived";
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center font-money font-semibold tabular-nums",
        sizeClasses[size],
        status === "active" ? "bg-primary-soft text-primary-soft-foreground" : "bg-muted text-subtle-foreground",
        className,
      )}
    >
      {code}
    </span>
  );
}
