"use client";

import { adminRoleToggleDialogMessages as messages } from "@/i18n/messages/th/admin/admin";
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

export function RoleToggleDialog({
  userId,
  userName,
  isGroupAdmin,
  cohortCode,
}: {
  userId: string;
  userName: string;
  isGroupAdmin: boolean;
  cohortCode: string;
}) {
  const enabled = !isGroupAdmin;
  const cancelRef = useRef<HTMLButtonElement>(null);

  return (
    <AlertDialog>
      <AlertDialogTrigger render={<Button size="sm" variant={isGroupAdmin ? "destructive" : "outline"} />}>
        {isGroupAdmin ? messages.text : messages.text2}
      </AlertDialogTrigger>
      <AlertDialogContent initialFocus={cancelRef}>
        <AlertDialogHeader>
          <AlertDialogTitle>{isGroupAdmin ? formatMessage(messages.text3, { userName: `${userName}` }) : formatMessage(messages.text4, { userName: `${userName}` })}</AlertDialogTitle>
          <AlertDialogDescription>
            {isGroupAdmin
              ? messages.text5
              : messages.text6}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel ref={cancelRef}>{messages.cancel}</AlertDialogCancel>
          <form action={`/api/admin/${cohortCode}/members/${userId}/group-admin`} method="POST">
            <input type="hidden" name="enabled" value={String(enabled)} />
            <AlertDialogAction type="submit" variant={isGroupAdmin ? "destructive" : "default"}>{messages.confirm}</AlertDialogAction>
          </form>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
