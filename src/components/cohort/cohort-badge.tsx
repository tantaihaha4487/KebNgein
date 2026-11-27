import { cohortCohortBadgeMessages as messages } from "@/i18n/messages/th/admin/cohort";

import { Badge } from "@/components/ui/badge";
import { formatCohortLabel } from "@/lib/cohorts/label";
import type { CohortView } from "@/lib/cohorts";
import { cn } from "@/lib/utils";

export function CohortBadge({
  cohort,
  currentAcademicYear,
}: {
  cohort: Pick<CohortView, "cohortCode" | "nickname" | "status">;
  currentAcademicYear: number;
}) {
  const archived = cohort.status === "archived";
  return (
    <Badge
      variant={archived ? "secondary" : "outline"}
      className={cn("min-h-8 max-w-full px-3 text-body-sm", archived && "text-subtle-foreground")}
    >
      <span className="truncate">{formatCohortLabel(cohort, currentAcademicYear)}</span>
      {archived && <span className="shrink-0">{messages.copy}</span>}
    </Badge>
  );
}
