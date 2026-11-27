"use client";

import { treasuryVoidTreasuryEntryDialogMessages as messages } from "@/i18n/messages/th/admin/treasury";


import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { BanIcon, Loader2Icon } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export function VoidTreasuryEntryDialog({ entryId, title, cohortCode }: { entryId: string; title: string; cohortCode: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: React.MouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    if (!reason.trim()) {
      toast.error(messages.errorToast);
      return;
    }
    setSubmitting(true);
    try {
      const response = await fetch(`/api/admin/${cohortCode}/treasury/entries/${entryId}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ voidReason: reason }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!response.ok || !data?.ok) {
        toast.error(data?.error ?? messages.errorToast2);
        return;
      }
      toast.success(messages.successToast);
      setReason("");
      setOpen(false);
      router.refresh();
    } catch {
      toast.error(messages.errorToast3);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger render={<Button variant="ghost" />}>
        <BanIcon aria-hidden />
        <span>{messages.cancel}</span>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{messages.cancel2}</AlertDialogTitle>
          <AlertDialogDescription>{messages.copy}{title}{messages.copy2}</AlertDialogDescription>
        </AlertDialogHeader>
        <div className="flex flex-col gap-2">
          <Label htmlFor={`void-reason-${entryId}`}>{messages.copy3}</Label>
          <Textarea id={`void-reason-${entryId}`} value={reason} onChange={(event) => setReason(event.target.value)} rows={3} required />
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={submitting}>{messages.copy4}</AlertDialogCancel>
          <AlertDialogAction onClick={submit} disabled={submitting} variant="destructive">
            {submitting ? <><Loader2Icon className="animate-spin" aria-hidden />{messages.loading}</> : messages.confirm}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
