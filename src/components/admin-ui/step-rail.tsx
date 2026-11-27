import { adminUiStepRailMessages as messages } from "@/i18n/messages/th/admin/admin-ui";

import { CheckIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export function StepRail({
  steps,
  current,
  completed = [],
  className,
}: {
  steps: { id: string; label: string }[];
  current: string;
  completed?: string[];
  className?: string;
}) {
  const currentIndex = Math.max(steps.findIndex((step) => step.id === current), 0);
  const currentStep = steps[currentIndex];

  return (
    <div role="group" aria-label={messages.ariaLabel} className={cn("min-w-0", className)}>
      <p className="mb-2 text-body-sm font-medium text-foreground sm:hidden">{messages.copy}{currentIndex + 1}{messages.copy2}{steps.length} · {currentStep?.label}
      </p>
      <div className="mb-3 flex gap-1 sm:hidden" aria-hidden="true">
        {steps.map((step, index) => (
          <span key={step.id} className={cn("h-1 flex-1 rounded-full", index <= currentIndex || completed.includes(step.id) ? "bg-primary" : "bg-border")} />
        ))}
      </div>
      <ol className="hidden min-w-0 flex-wrap items-center gap-x-3 gap-y-2 sm:flex">
        {steps.map((step, index) => {
          const isCurrent = step.id === current;
          const isDone = completed.includes(step.id) || index < currentIndex;

          return (
            <li key={step.id} className="flex min-w-0 items-center gap-2">
              <span
                aria-current={isCurrent ? "step" : undefined}
                className={cn(
                  "flex size-6 shrink-0 items-center justify-center rounded-full border text-caption font-medium",
                  isCurrent && "border-primary bg-primary text-primary-foreground",
                  isDone && !isCurrent && "border-success/20 bg-success/[0.12] text-success-foreground",
                  !isCurrent && !isDone && "border-border bg-card text-subtle-foreground",
                )}
              >
                {isDone && !isCurrent ? <CheckIcon aria-hidden className="size-3.5" /> : index + 1}
              </span>
              <span className={cn("min-w-0 truncate text-body-sm", isCurrent ? "font-medium text-foreground" : "text-subtle-foreground")}>{step.label}</span>
              {index < steps.length - 1 && <span aria-hidden="true" className="ml-1 h-px w-8 shrink-0 bg-border" />}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
