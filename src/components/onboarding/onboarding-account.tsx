import { signOut } from "@/auth";
import { Button } from "@/components/ui/button";

/** Shows which Google account is being linked and provides a clear exit/switch path. */
export function OnboardingAccount({ accountLabel }: { accountLabel: string }) {
  async function signOutAction() {
    "use server";
    await signOut({ redirectTo: "/" });
  }

  return (
    <div className="flex w-full flex-wrap items-center justify-between gap-2">
      <p className="min-w-0 flex-1 text-body-sm text-subtle-foreground">
        บัญชี Google{" "}
        <span className="block break-all font-medium text-foreground sm:inline">{accountLabel}</span>
      </p>
      <form action={signOutAction}>
        <Button type="submit" variant="outline" size="sm" className="min-h-11 shrink-0">
          ออกจากระบบ
        </Button>
      </form>
    </div>
  );
}
