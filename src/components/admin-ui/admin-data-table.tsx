import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** A horizontally scrollable admin table with a page-specific, named region. */
export function AdminDataTable({
  label,
  children,
  className,
  ...tableProps
}: ComponentProps<"table"> & { label: string }) {
  return (
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      className="relative w-full overflow-x-auto overscroll-x-contain rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/25"
    >
      <table
        data-slot="table"
        className={cn("w-full caption-bottom text-body-sm", className)}
        {...tableProps}
      >
        {children}
      </table>
    </div>
  );
}
