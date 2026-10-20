"use client";

import { m } from "motion/react";
import { SPRING } from "@/lib/motion";
import { cn } from "@/lib/utils";

/**
 * Press/hover affordance for whole rows and cards that behave like buttons.
 *
 * Hover lift is `@media (hover:hover)`-gated by Framer's own pointer handling, and the tap
 * scale gives touch users the physical confirmation a hover state can't. The wrapper is
 * decorative; nested links or buttons provide the keyboard action, so it stays out of Tab order.
 */
export function Pressable({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <m.div
      className={cn(className)}
      tabIndex={-1}
      whileHover={{ y: -2 }}
      whileTap={{ scale: 0.98, y: 0 }}
      transition={SPRING}
    >
      {children}
    </m.div>
  );
}
