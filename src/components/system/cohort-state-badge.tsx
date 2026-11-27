import { systemCohortStateBadgeMessages as messages } from "@/i18n/messages/th/admin/system";

import { ArchiveIcon, CircleCheckIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";

export function CohortStateBadge({ status }: { status: "active" | "archived" }) {
  const ActiveIcon = status === "active" ? CircleCheckIcon : ArchiveIcon;
  return <Badge variant={status === "active" ? "success" : "secondary"} className="gap-1.5">
    <ActiveIcon aria-hidden />{status === "active" ? messages.text : messages.text2}
  </Badge>;
}
