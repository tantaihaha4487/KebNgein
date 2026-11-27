"use client";

import { adminManualResendButtonMessages as messages } from "@/i18n/messages/th/admin/admin";


import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2Icon, MailIcon } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";

export function ManualResendButton({ paymentId, cohortCode }: { paymentId: string; cohortCode: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function resend() {
    setSubmitting(true);
    try {
      const response = await fetch(`/api/admin/${cohortCode}/payments/${paymentId}/resend-notice`, { method: "POST" });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!response.ok || !data?.ok) {
        toast.error(data?.error ?? messages.errorToast);
        return;
      }
      toast.success(messages.successToast);
      setOpen(false);
      router.refresh();
    } catch {
      toast.error(messages.errorToast2);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger render={<Button size="sm" variant="outline" /> }>
        <MailIcon aria-hidden />{messages.submit}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{messages.submit2}</AlertDialogTitle>
          <AlertDialogDescription>{messages.copy}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={submitting}>{messages.cancel}</AlertDialogCancel>
          <AlertDialogAction onClick={resend} disabled={submitting}>
            {submitting && <Loader2Icon className="animate-spin" aria-hidden />}{messages.confirm}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
