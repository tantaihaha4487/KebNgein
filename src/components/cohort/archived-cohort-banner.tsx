import { cohortArchivedCohortBannerMessages as messages } from "@/i18n/messages/th/admin/cohort";

import { AlertTriangleIcon } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";

export function ArchivedCohortBanner({ status }: { status: "active" | "archived" }) {
  if (status !== "archived") return null;

  return (
    <Alert className="border-warning/40 bg-warning/[0.08]">
      <AlertTriangleIcon className="text-warning-foreground" aria-hidden />
      <AlertDescription className="text-warning-foreground">{messages.copy}</AlertDescription>
    </Alert>
  );
}
