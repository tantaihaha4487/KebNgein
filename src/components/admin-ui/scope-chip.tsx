import { adminUiScopeChipMessages as messages } from "@/i18n/messages/th/admin/admin-ui";

import { Layers3Icon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { CohortMonogram } from "@/components/admin-ui/cohort-monogram";
import type { AdminScope } from "@/components/admin-ui/scope";
import { cn } from "@/lib/utils";
import { cohortNameWithoutCode } from "@/lib/cohorts/label";

export function ScopeChip({ scope, className }: { scope: AdminScope; className?: string }) {
  return (
    <Badge
      variant="outline"
      aria-label={scope.kind === "cohort" ? scope.label : messages.ariaLabel}
      className={cn("min-h-8 gap-2 rounded-md px-2.5 text-body-sm", className)}
    >
      {scope.kind === "system" ? (
        <span aria-hidden="true" className="inline-flex size-6 items-center justify-center rounded-sm bg-primary-soft text-primary-soft-foreground">
          <Layers3Icon className="size-4" />
        </span>
      ) : (
        <CohortMonogram code={scope.cohortCode} status={scope.status} size="sm" />
      )}
      <span className="min-w-0 truncate">
        {scope.kind === "system" ? messages.ariaLabel : cohortNameWithoutCode(scope.cohortCode, scope.label)}
      </span>
    </Badge>
  );
}
