import type { Transition, Variants } from "motion/react";

/**
 * Motion tokens for KebNgein.
 *
 * Tuned to DESIGN.md's "calm, trustworthy, clinical" philosophy: nothing bouncy, nothing
 * that draws attention to itself. Motion here exists to explain *where things came from*
 * and *what just changed* — if you notice the animation, it is too slow or too large.
 *
 * The one deliberate exception is `attentionPulse`, reserved exclusively for overdue
 * payments. It works precisely because nothing else on the screen moves at rest.
 */

/** Seconds. `fast` = hover/press, `default` = enter/exit, `slow` = page + number count-up. */
export const DURATION = {
  fast: 0.15,
  default: 0.25,
  slow: 0.4,
} as const;

/** Expo-out. Fast departure, long soft settle — reads as "confident", not "springy". */
export const EASE_OUT = [0.16, 1, 0.3, 1] as const;

/** For anything the user directly taps or drags. */
export const SPRING: Transition = {
  type: "spring",
  stiffness: 400,
  damping: 30,
  mass: 0.8,
};

/** 30ms between list children — enough to read as a sequence, too little to feel slow. */
export const STAGGER = 0.03;

export const TRANSITION: Transition = {
  duration: DURATION.default,
  ease: EASE_OUT,
};

/**
 * Enter toward the resting position, exit away from it — never exit the way you entered,
 * or the element reads as "re-entering backwards" instead of leaving.
 */
export const fadeInUp: Variants = {
  hidden: { opacity: 0, y: 8 },
  visible: { opacity: 1, y: 0, transition: TRANSITION },
  exit: { opacity: 0, y: -4, transition: { duration: DURATION.fast, ease: EASE_OUT } },
};

export const fadeIn: Variants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: TRANSITION },
  exit: { opacity: 0, transition: { duration: DURATION.fast, ease: EASE_OUT } },
};

export const staggerContainer: Variants = {
  hidden: {},
  visible: {
    transition: { staggerChildren: STAGGER, delayChildren: 0.02 },
  },
  exit: {},
};

/** Press affordance. Lift on hover (pointer only), settle on tap. */
export const pressable = {
  whileHover: { y: -2 },
  whileTap: { scale: 0.98, y: 0 },
  transition: SPRING,
} as const;

/** Row leaving a queue: fade + collapse, so the list visibly shortens. */
export const collapseOut: Variants = {
  exit: {
    opacity: 0,
    height: 0,
    marginTop: 0,
    marginBottom: 0,
    transition: { duration: DURATION.default, ease: EASE_OUT },
  },
};
