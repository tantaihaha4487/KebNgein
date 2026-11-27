"use client";

import { adminToggleStudentStatusDialogMessages as messages } from "@/i18n/messages/th/admin/admin";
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
import type { StudentRecordStatus } from "@/lib/constants";

export function ToggleStudentStatusDialog({
  studentRecordId,
  fullName,
  status,
  hideTrigger = false,
  open,
  onOpenChange,
  finalFocus,
}: {
  studentRecordId: string;
  fullName: string;
  status: StudentRecordStatus;
  hideTrigger?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  finalFocus?: () => HTMLElement | null;
}) {
  const isDisabled = status === "disabled";
  const cancelRef = useRef<HTMLButtonElement>(null);

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      {!hideTrigger && <AlertDialogTrigger render={<Button
        size="sm"
        variant="outline"
        className={!isDisabled ? "border-destructive/40 text-destructive hover:border-destructive hover:bg-destructive/10 hover:text-destructive" : undefined}
      />}>
        {isDisabled ? messages.text : messages.close}
      </AlertDialogTrigger>}
      <AlertDialogContent initialFocus={cancelRef} finalFocus={finalFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>{isDisabled ? formatMessage(messages.text2, { fullName: `${fullName}` }) : formatMessage(messages.close2, { fullName: `${fullName}` })}</AlertDialogTitle>
          <AlertDialogDescription>
            {isDisabled
              ? messages.text3
              : messages.text4}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel ref={cancelRef}>{messages.cancel}</AlertDialogCancel>
          <form action={`/api/admin/system/students/${studentRecordId}/toggle-status`} method="POST">
            <AlertDialogAction type="submit" variant={isDisabled ? "default" : "destructive"}>{messages.confirm}</AlertDialogAction>
          </form>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
