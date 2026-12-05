"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2Icon, RefreshCwIcon } from "lucide-react";
import { adminReverifySlipButtonMessages as messages } from "@/i18n/messages/th/payments/app";
import { Button } from "@/components/ui/button";

export function ReverifySlipButton({
  cohortCode,
  paymentId,
}: {
  cohortCode: string;
  paymentId: string;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function handleReverify() {
    if (loading) return;
    setLoading(true);
    try {
      const response = await fetch(`/api/admin/${cohortCode}/payments/${paymentId}/verify-slip`, {
        method: "POST",
      });
      const data = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) {
        toast.error(data?.error ?? messages.errorToast);
        return;
      }
      toast.success(messages.successToast);
      router.refresh();
    } catch {
      toast.error(messages.errorToast);
    } finally {
      setLoading(false);
    }
  }

  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      disabled={loading}
      onClick={() => void handleReverify()}
    >
      {loading ? <Loader2Icon className="animate-spin" aria-hidden /> : <RefreshCwIcon aria-hidden />}
      {loading ? messages.loadingLabel : messages.buttonLabel}
    </Button>
  );
}
