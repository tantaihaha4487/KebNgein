import { signOut } from "@/auth";
import { Button } from "@/components/ui/button";

/** Shows which Google account is being linked and provides a clear exit/switch path. */
export function OnboardingAccount({ accountLabel }: { accountLabel: string }) {
  async function signOutAction() {
    "use server";
    await signOut({ redirectTo: "/" });
  }

  return (
    <div className="flex w-full max-w-md flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-card px-3 py-2">
      <p className="min-w-0 text-body-sm text-subtle-foreground">
        กำลังใช้บัญชี Google{" "}
        <span className="block break-all font-medium text-foreground sm:inline">{accountLabel}</span>
      </p>
      <form action={signOutAction}>
        <Button type="submit" variant="outline" className="min-h-11">
          ออกจากระบบ / เปลี่ยนบัญชี
        </Button>
      </form>
    </div>
  );
}
