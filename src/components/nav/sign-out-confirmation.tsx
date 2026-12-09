"use client";

import { useRef, useState, useTransition } from "react";
import { LogOutIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader,
  AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { signOutConfirmationMessages as messages } from "@/i18n/messages/th/auth/sign-out";

export function SignOutConfirmation({
  signOutAction,
  className,
}: {
  signOutAction: () => Promise<void>;
  className: string;
}) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const cancelRef = useRef<HTMLButtonElement>(null);

  return (
    <AlertDialog open={open} onOpenChange={(nextOpen) => !pending && setOpen(nextOpen)}>
      <AlertDialogTrigger render={<Button type="button" variant="ghost" size="sm" className={className} />}>
        <LogOutIcon aria-hidden />
        <span className="hidden sm:inline">{messages.signOut}</span>
        <span className="sr-only sm:hidden">{messages.signOut}</span>
      </AlertDialogTrigger>
      <AlertDialogContent initialFocus={cancelRef}>
        <AlertDialogHeader>
          <AlertDialogTitle>{messages.title}</AlertDialogTitle>
          <AlertDialogDescription>{messages.description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel ref={cancelRef} disabled={pending} className="min-h-11">
            {messages.cancel}
          </AlertDialogCancel>
          <AlertDialogAction
            type="button"
            variant="destructive"
            aria-busy={pending || undefined}
            disabled={pending}
            className="min-h-11"
            onClick={() => startTransition(async () => { await signOutAction(); })}
          >
            {pending ? messages.pending : messages.signOut}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
