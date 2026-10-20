"use client";

import { AnimatePresence, m } from "motion/react";
import { DURATION, EASE_OUT } from "@/lib/motion";
import { cn } from "@/lib/utils";

export function StickyActionBar({
  open,
  children,
  label,
  anchor = "top",
  className,
}: {
  open: boolean;
  children: React.ReactNode;
  label: string;
  anchor?: "top" | "bottom";
  className?: string;
}) {
  return (
    <AnimatePresence initial={false}>
      {open && (
        <m.div
          role="region"
          aria-label={label}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 4 }}
          transition={{ duration: DURATION.fast, ease: EASE_OUT }}
          className={cn(
            "sticky z-30 rounded-lg border border-primary/20 bg-card p-3 shadow-lg",
            anchor === "bottom"
              ? "bottom-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
              : "top-[calc(var(--admin-topbar-h)+0.5rem)]",
            className,
          )}
        >
          {children}
        </m.div>
      )}
    </AnimatePresence>
  );
}
