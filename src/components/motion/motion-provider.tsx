"use client";

import { LazyMotion, MotionConfig, domAnimation } from "motion/react";

/**
 * One global motion boundary.
 *
 * - `LazyMotion` + `domAnimation` ships the ~18KB feature set instead of the full ~40KB
 *   bundle. Every component below must use `m.*`, not `motion.*`, or the tree-shaking is
 *   defeated.
 * - `reducedMotion="user"` makes every animation in the app honour the OS setting without
 *   a single per-component check.
 */
export function MotionProvider({ children }: { children: React.ReactNode }) {
  return (
    <LazyMotion features={domAnimation} strict>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </LazyMotion>
  );
}
