import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { FadeIn } from "@/components/motion/fade-in";
import { OnboardingAccount } from "@/components/onboarding/onboarding-account";
import { OnboardingSteps } from "@/components/onboarding/onboarding-steps";

export function OnboardingPanel({
  accountLabel,
  currentStep,
  children,
}: {
  accountLabel: string;
  currentStep?: 1 | 2 | 3;
  children: ReactNode;
}) {
  return (
    <main id="main-content" tabIndex={-1} className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center px-4 py-8 outline-none sm:py-12">
      <FadeIn className="w-full max-w-xl">
        <Card variant="elevated" className="w-full gap-0 py-0">
          <div className="flex flex-col gap-5 border-b border-border px-4 py-4 sm:px-6 sm:py-5">
            <OnboardingAccount accountLabel={accountLabel} />
            {currentStep && <OnboardingSteps current={currentStep} />}
          </div>
          <div className="flex flex-col gap-4 px-4 py-5 sm:px-6 sm:py-6">
            {children}
          </div>
        </Card>
      </FadeIn>
    </main>
  );
}
