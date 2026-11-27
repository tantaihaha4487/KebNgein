import { onboardingOnboardingAccountMessages as messages } from "@/i18n/messages/th/auth/onboarding";

import { signOut } from "@/auth";
import { Button } from "@/components/ui/button";

/** Shows which Google account is being linked and provides a clear exit/switch path. */
export function OnboardingAccount({ accountLabel }: { accountLabel: string }) {
  async function signOutAction() {
    "use server";
    await signOut({ redirectTo: "/" });
  }

  return (
    <div className="flex w-full flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between">
      <p className="min-w-0 max-w-full text-body-sm text-subtle-foreground sm:flex-1">{messages.copy}{" "}
        <span className="block font-medium text-foreground [overflow-wrap:anywhere] sm:inline">{accountLabel}</span>
      </p>
      <form action={signOutAction}>
        <Button type="submit" variant="outline" size="sm" className="min-h-11 shrink-0">{messages.signOut}</Button>
      </form>
    </div>
  );
}
