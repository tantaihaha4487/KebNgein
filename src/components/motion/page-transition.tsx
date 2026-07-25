"use client";

import { m } from "motion/react";
import { usePathname } from "next/navigation";
import { DURATION, EASE_OUT } from "@/lib/motion";
import { cn } from "@/lib/utils";

/**
 * Route-level entrance. Keyed on the pathname so each navigation replays it, giving the
 * user a "this is a new place" cue that an instant swap doesn't provide.
 *
 * Deliberately no exit animation: Next's App Router unmounts the old tree before the new
 * one renders, so an exit would only ever delay the thing the user asked for.
 */
export function PageTransition({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const pathname = usePathname();

  return (
    <m.div
      key={pathname}
      className={cn("flex flex-1 flex-col", className)}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: DURATION.default, ease: EASE_OUT }}
    >
      {children}
    </m.div>
  );
}
