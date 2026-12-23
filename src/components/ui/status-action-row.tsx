import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

// A passive badge and its adjacent action share the compact control height.
// Keep the badge non-interactive; never reduce the mobile action touch target.
export function StatusActionRow({ status, action, className }: {
  status: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  if (!action) return <div className={className}>{status}</div>;
  return (
    <div className={cn(
      "flex flex-wrap items-center gap-2 [&>[data-slot=badge]]:h-11 [&>[data-slot=badge]]:py-0 [&>[data-slot=badge]]:text-body-sm [&>[data-slot=button]]:h-11 sm:[&>[data-slot=badge]]:h-8 sm:[&>[data-slot=button]]:h-8",
      className,
    )}>
      {status}
      {action}
    </div>
  );
}
