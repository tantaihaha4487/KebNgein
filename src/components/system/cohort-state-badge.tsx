import { ArchiveIcon, CircleCheckIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";

export function CohortStateBadge({ status }: { status: "active" | "archived" }) {
  const ActiveIcon = status === "active" ? CircleCheckIcon : ArchiveIcon;
  return <Badge variant={status === "active" ? "success" : "secondary"} className="gap-1.5">
    <ActiveIcon aria-hidden />{status === "active" ? "เปิดใช้งาน" : "เก็บถาวร"}
  </Badge>;
}
