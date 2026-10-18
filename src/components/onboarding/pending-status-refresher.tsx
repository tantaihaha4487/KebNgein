"use client";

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
  const { update } = useSession();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [checking, setChecking] = useState(false);

  async function handleCheck() {
    setChecking(true);
    try {
      // Pass an (even empty) object: bare update() silently degrades to a plain
      // GET session refetch instead of the explicit trigger==="update" POST.
      const session = await update({});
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
      toast.info("สถานะยังคงรอตรวจสอบ ยังไม่มีการเปลี่ยนแปลง");
    } finally {
      setChecking(false);
    }
  }

  return (
    <Button
      variant="outline"
      className="w-full"
      onClick={handleCheck}
      disabled={checking || isPending}
    >
      {checking || isPending ? "กำลังตรวจสอบ..." : "ตรวจสอบสถานะอีกครั้ง"}
    </Button>
  );
}
