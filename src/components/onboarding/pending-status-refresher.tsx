"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

/**
 * The session JWT only refreshes on sign-in or an explicit update() call
 * (see AGENTS.md Auth.js v5 gotchas), so a member whose admin approved/rejected
 * them while this page was open needs a manual nudge to pick up the new
 * status without signing out and back in.
 */
export function PendingStatusRefresher() {
  const { update } = useSession();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [checking, setChecking] = useState(false);

  async function handleCheck() {
    setChecking(true);
    try {
      // update() must be called with an (even empty) object argument — with no
      // arguments at all it silently degrades to a plain GET session refetch
      // and never reaches the jwt callback's trigger==="update" DB re-read.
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
