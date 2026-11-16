"use client";

import { m } from "motion/react";
import { DURATION, EASE_OUT, fadeInUp } from "@/lib/motion";

/**
 * Client wrapper that takes server-rendered `children` as a prop, so wrapping a section in
 * an animation never turns the surrounding page into a client component.
 * Render the visible variant on the server too: a paused animation or delayed
 * hydration must never leave essential page content at opacity zero.
 */
export function FadeIn({
  children,
  delay = 0,
  className,
}: {
  children: React.ReactNode;
  delay?: number;
  className?: string;
}) {
  return (
    <m.div
      className={className}
      variants={fadeInUp}
      initial={false}
      animate="visible"
      transition={{ duration: DURATION.default, ease: EASE_OUT, delay }}
    >
      {children}
    </m.div>
  );
}
