"use client";

import { adminToggleBillingCycleDialogMessages as messages } from "@/i18n/messages/th/admin/admin";
import { formatMessage } from "@/i18n/format-message";


import { useRef } from "react";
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

export function ToggleBillingCycleDialog({
  billingCycleId,
  cohortCode,
  name,
  active,
}: {
  billingCycleId: string;
  cohortCode: string;
  name: string;
  active: boolean;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);

  return (
    <AlertDialog>
      <AlertDialogTrigger render={<Button size="sm" variant="outline" />}>
        {active ? messages.text : messages.text2}
      </AlertDialogTrigger>
      <AlertDialogContent initialFocus={cancelRef}>
        <AlertDialogHeader>
          <AlertDialogTitle>{active ? formatMessage(messages.text3, { name: `${name}` }) : formatMessage(messages.text4, { name: `${name}` })}</AlertDialogTitle>
          <AlertDialogDescription>
            {active
              ? messages.text5
              : messages.text6}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel ref={cancelRef}>{messages.cancel}</AlertDialogCancel>
          <form action={`/api/admin/${cohortCode}/billing-cycles/${billingCycleId}/toggle-active`} method="POST">
            <AlertDialogAction type="submit" variant={active ? "destructive" : "default"}>{messages.confirm}</AlertDialogAction>
          </form>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
