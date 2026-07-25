"use client";

import { m } from "motion/react";
import { fadeInUp, staggerContainer } from "@/lib/motion";
import { cn } from "@/lib/utils";

/**
 * A list whose children arrive 30ms apart. Reading a staggered list feels faster than the
 * same list appearing at once, because the eye is given an order to follow instead of a
 * wall to parse.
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
      initial="hidden"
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
