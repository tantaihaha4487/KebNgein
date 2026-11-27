"use client";

import { onboardingPendingStatusRefresherMessages as messages } from "@/i18n/messages/th/auth/onboarding";


import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

/**
 * Middleware routes on the session cookie, which only picks up a new status when
 * something re-issues it (see AGENTS.md Auth.js v5 gotchas). A member whose admin
 * approved/rejected them while this page was open gets a manual nudge to rewrite it
 * now, without signing out and back in.
 */
export function PendingStatusRefresher() {
  const { update, status } = useSession();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [checking, setChecking] = useState(false);
  const recoveryMessage = messages.recoveryMessage;

  async function handleCheck() {
    setChecking(true);
    try {
      // Pass an (even empty) object: bare update() silently degrades to a plain
      // GET session refetch instead of the explicit trigger==="update" POST.
      const session = await update({});
      if (!session?.user) {
        // Auth.js returns null for network and JSON parsing failures.
        toast.error(recoveryMessage);
        return;
      }
      const status = session?.user?.status;
      const role = session?.user?.role;

      if (status === "active") {
        startTransition(() => router.replace(role === "admin" ? "/admin" : "/dashboard"));
        return;
      }
      if (status === "rejected") {
        startTransition(() => router.replace("/onboarding/rejected"));
        return;
      }
      toast.info(messages.infoToast);
    } catch {
      toast.error(recoveryMessage);
    } finally {
      setChecking(false);
    }
  }

  return (
    <Button
      variant="outline"
      className="w-full"
      onClick={handleCheck}
      disabled={status === "loading" || checking || isPending}
    >
      {checking || isPending ? messages.loading : messages.text}
    </Button>
  );
}
