import { adminUiCohortNameMessages as messages } from "@/i18n/messages/th/admin/admin-ui";

import { CohortMonogram } from "@/components/admin-ui/cohort-monogram";
import { formatCohortLabel } from "@/lib/cohorts/label";
import type { CohortView } from "@/lib/cohorts";
import { cn } from "@/lib/utils";

/** Monogram + plain label for lists: the code shows once, the nickname sits on a quieter second line. */
export function CohortName({
  cohort,
  currentAcademicYear,
  size = "sm",
  showMonogram = true,
  className,
}: {
  cohort: Pick<CohortView, "cohortCode" | "nickname" | "status">;
  currentAcademicYear: number;
  size?: "sm" | "md";
  showMonogram?: boolean;
  className?: string;
}) {
  const [primary, ...rest] = splitLabel(formatCohortLabel(cohort, currentAcademicYear));
  const secondary = [...rest, cohort.status === "archived" ? messages.secondary : null].filter(Boolean).join(" · ");

  return (
    <span className={cn("flex min-w-0 items-center gap-3", className)}>
      {showMonogram && <CohortMonogram code={cohort.cohortCode} status={cohort.status} size={size} />}
      <span className="min-w-0">
        <span className={cn("block text-body-sm font-medium", cohort.status === "archived" ? "text-subtle-foreground" : "text-foreground")}>{primary}</span>
        {secondary && <span className="block text-caption text-subtle-foreground">{secondary}</span>}
      </span>
    </span>
  );
}

/** "รุ่น 60 · ปี 5+ · ชื่อเล่น" → ["รุ่น 60 · ปี 5+", "ชื่อเล่น"]. */
function splitLabel(label: string): string[] {
  const parts = label.split(" · ");
  return [parts.slice(0, 2).join(" · "), ...parts.slice(2)];
}
