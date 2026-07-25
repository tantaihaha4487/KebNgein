import { CheckIcon } from "lucide-react";

import { cn } from "@/lib/utils";

const STEPS = [
  { id: 1, label: "ยินยอม PDPA" },
  { id: 2, label: "รหัสนักศึกษา" },
  { id: 3, label: "รอตรวจสอบ" },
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
    <ol className="flex w-full max-w-md items-center gap-2" aria-label="ขั้นตอนการลงทะเบียน">
      {STEPS.map((step, index) => {
        const isDone = step.id < current;
        const isCurrent = step.id === current;
        return (
          <li key={step.id} className="flex flex-1 items-center gap-2">
            <div className="flex flex-1 flex-col gap-1.5">
              <div className="flex items-center gap-2">
                <span
                  aria-hidden
                  className={cn(
                    "flex size-6 shrink-0 items-center justify-center rounded-full text-caption transition-colors",
                    isDone && "bg-success/[0.15] text-success-foreground",
                    isCurrent && "bg-primary text-primary-foreground",
                    !isDone && !isCurrent && "bg-secondary text-subtle-foreground"
                  )}
                >
                  {isDone ? <CheckIcon className="size-3.5" /> : step.id}
                </span>
                {index < STEPS.length - 1 && (
                  <span
                    aria-hidden
                    className={cn(
                      "h-px flex-1 transition-colors",
                      isDone ? "bg-success/40" : "bg-border"
                    )}
                  />
                )}
              </div>
              <span
                className={cn(
                  "text-caption",
                  isCurrent ? "font-medium text-foreground" : "text-subtle-foreground"
                )}
              >
                {step.label}
                {isCurrent && <span className="sr-only"> (ขั้นตอนปัจจุบัน)</span>}
              </span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
