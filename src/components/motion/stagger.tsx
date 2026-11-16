"use client";

import { m } from "motion/react";
import { fadeInUp, staggerContainer } from "@/lib/motion";
import { cn } from "@/lib/utils";

/**
 * Shared list motion boundary. Initial content stays visible, including before
 * hydration and in browsers that pause animation playback.
 */
export function StaggerList({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <m.div
      className={cn("flex flex-col", className)}
      variants={staggerContainer}
      initial={false}
      animate="visible"
    >
      {children}
    </m.div>
  );
}

export function StaggerItem({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <m.div className={className} variants={fadeInUp}>
      {children}
    </m.div>
  );
}
