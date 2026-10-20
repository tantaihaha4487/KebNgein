"use client";

import { useEffect, useMemo, useState } from "react";
import { useReducedMotion } from "motion/react";

export {
  formatBahtTick,
  formatThaiDay,
  formatThaiMonth,
} from "./chart-formatters";

/**
 * Recharts animates the first client entry, then rests. Waiting for the motion
 * preference to resolve also keeps server rendering and reduced-motion users still.
 */
export function useChartAnimation() {
  const reducedMotion = useReducedMotion();
  const [hasEntered, setHasEntered] = useState(false);

  useEffect(() => {
    if (reducedMotion !== false || hasEntered) return;

    const timeout = window.setTimeout(() => setHasEntered(true), 400);
    return () => window.clearTimeout(timeout);
  }, [hasEntered, reducedMotion]);

  return useMemo(
    () => ({
      isAnimationActive: !hasEntered && reducedMotion === false,
      animationDuration: 400 as const,
      animationEasing: "ease-out" as const,
    }),
    [hasEntered, reducedMotion],
  );
}

