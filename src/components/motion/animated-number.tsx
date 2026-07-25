"use client";

import { useEffect, useState } from "react";
import { animate, useReducedMotion } from "motion/react";
import { DURATION, EASE_OUT } from "@/lib/motion";
import { formatBaht } from "@/lib/validation/amount";
import { cn } from "@/lib/utils";

/**
 * Counts a ฿ figure up on mount.
 *
 * This is the one place motion is allowed to be noticed: on a money screen the balance is
 * the single number the user came for, and a brief count-up anchors the eye to it before
 * anything else is read.
 *
 * Implementation notes:
 * - State is seeded with the *final* value, so the correct figure server-renders and there
 *   is no flash of "0.00" before hydration. The effect rewinds to 0 and replays forward
 *   only once JS is running; if the user prefers reduced motion it never runs at all and
 *   the resting value is simply what was already on screen.
 * - The interpolated value goes through React state rather than a direct `textContent`
 *   write. Mutating a text node React owns races its reconciler and can throw
 *   `removeChild` during unmount. `animate`'s callbacks are async, so this never trips the
 *   set-state-in-effect rule.
 * - Money stays integer satang throughout — only the display value is interpolated, and
 *   the final frame is snapped to the exact prop so the resting figure is never a
 *   rounding artefact.
 */
export function AnimatedNumber({
  satang,
  unit = "บาท",
  className,
}: {
  satang: number;
  unit?: string | null;
  className?: string;
}) {
  const reduced = useReducedMotion();
  const [displaySatang, setDisplaySatang] = useState(satang);

  useEffect(() => {
    if (reduced) return;

    const controls = animate(0, satang, {
      duration: DURATION.slow,
      ease: EASE_OUT,
      onUpdate: (value) => setDisplaySatang(Math.round(value)),
      onComplete: () => setDisplaySatang(satang),
    });

    return () => controls.stop();
  }, [satang, reduced]);

  // The unit sits outside the mono run: Fira Code's space is far wider than the sans one,
  // which at display size opens a visible gap between the figure and "บาท".
  return (
    <span className={cn("inline-flex items-baseline gap-1.5", className)}>
      <span className="font-money">{formatBaht(displaySatang)}</span>
      {unit && <span className="font-heading text-h3">{unit}</span>}
    </span>
  );
}
