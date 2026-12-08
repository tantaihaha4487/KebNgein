"use client";

import { adminNotifyUnpaidButtonMessages as messages } from "@/i18n/messages/th/admin/admin";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2Icon, MailIcon } from "lucide-react";
import { formatMessage } from "@/i18n/format-message";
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

export function NotifyUnpaidButton({
  cohortCode,
  collectionId,
  unnotifiedUnpaidCount,
  emailSendingEnabled,
}: {
  cohortCode: string;
  collectionId: string;
  unnotifiedUnpaidCount: number;
  emailSendingEnabled: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const disabled = !emailSendingEnabled || unnotifiedUnpaidCount <= 0;
  const label =
    unnotifiedUnpaidCount > 0
      ? formatMessage(messages.buttonLabelWithCount, { count: unnotifiedUnpaidCount.toLocaleString("th-TH") })
      : messages.buttonLabel;
  const titleAttr = !emailSendingEnabled
    ? messages.emailDisabledHint
    : unnotifiedUnpaidCount <= 0
      ? messages.noRecipientsHint
      : undefined;

  async function handleConfirm() {
    setSubmitting(true);
    try {
      const response = await fetch(`/api/admin/${cohortCode}/collections/${collectionId}/notify-unpaid`, {
        method: "POST",
      });
      const data = (await response.json().catch(() => null)) as {
        ok?: boolean;
        queued?: number;
        error?: string;
      } | null;
      if (!response.ok || !data?.ok) {
        toast.error(data?.error ?? messages.errorToast);
        return;
      }
      const queued = data.queued ?? 0;
      toast.success(
        queued > 0
          ? formatMessage(messages.successToast, { queued: queued.toLocaleString("th-TH") })
          : messages.noNewQueuedToast,
      );
      setOpen(false);
      router.refresh();
    } catch {
      toast.error(messages.errorToast);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger
        render={
          <Button size="sm" disabled={disabled} title={titleAttr} />
        }
      >
        <MailIcon aria-hidden />
        {label}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{messages.dialogTitle}</AlertDialogTitle>
          <AlertDialogDescription>
            {formatMessage(messages.dialogDescription, { count: unnotifiedUnpaidCount.toLocaleString("th-TH") })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={submitting}>{messages.cancel}</AlertDialogCancel>
          <AlertDialogAction onClick={handleConfirm} disabled={submitting}>
            {submitting && <Loader2Icon className="animate-spin" aria-hidden />}
            {messages.confirm}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
