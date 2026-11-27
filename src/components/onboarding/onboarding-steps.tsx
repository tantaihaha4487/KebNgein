import { onboardingOnboardingStepsMessages as messages } from "@/i18n/messages/th/auth/onboarding";

import { CheckIcon } from "lucide-react";

import { cn } from "@/lib/utils";

const STEPS = [
  { id: 1, label: messages.label },
  { id: 2, label: messages.studentId },
  { id: 3, label: messages.pendingReview },
] as const;

/**
 * Progress through onboarding.
 *
 * The flow previously gave no sense of length — each screen looked like it might be the
 * last, or one of many. Showing three fixed steps with the current one marked turns an
 * open-ended process into a short, finishable one, and completed steps stay visibly done
 * so backtracking never feels like lost work.
 */
export function OnboardingSteps({ current }: { current: 1 | 2 | 3 }) {
  return (
    <ol className="grid w-full grid-cols-3" aria-label={messages.ariaLabel}>
      {STEPS.map((step, index) => {
        const isDone = step.id < current;
        const isCurrent = step.id === current;
        return (
          <li
            key={step.id}
            aria-current={isCurrent ? "step" : undefined}
            className="relative flex flex-col items-center gap-1.5 text-center"
          >
            {index < STEPS.length - 1 && (
              // Runs from this circle's edge to the next one's, so every step sits
              // centred in its own third and the line reads as one continuous track.
              <span
                aria-hidden
                className={cn(
                  "absolute top-3.5 right-[calc(-50%+1.375rem)] left-[calc(50%+1.375rem)] h-0.5 -translate-y-1/2 rounded-full transition-colors",
                  isDone ? "bg-success/50" : "bg-border"
                )}
              />
            )}
            <span
              aria-hidden
              className={cn(
                "flex size-7 shrink-0 items-center justify-center rounded-full text-caption font-medium transition-colors",
                isDone && "bg-success/[0.15] text-success-foreground",
                isCurrent && "bg-primary text-primary-foreground ring-4 ring-primary/15",
                !isDone && !isCurrent && "bg-secondary text-subtle-foreground"
              )}
            >
              {isDone ? <CheckIcon className="size-4" /> : step.id}
            </span>
            <span
              className={cn(
                "text-caption text-balance",
                isCurrent ? "font-medium text-foreground" : "text-subtle-foreground"
              )}
            >
              {step.label}
              {isCurrent && <span className="sr-only">{messages.copy}</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
