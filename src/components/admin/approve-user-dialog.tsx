"use client";

import { adminApproveUserDialogMessages as messages } from "@/i18n/messages/th/admin/admin";


import { useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { STUDENT_ID_LENGTH } from "@/lib/constants";

export function ApproveUserDialog({
  userId,
  userName,
  defaultStudentId,
  triggerClassName,
}: {
  userId: string;
  userName: string;
  defaultStudentId: string;
  triggerClassName?: string;
}) {
  const [submitting, setSubmitting] = useState(false);
  const submissionStarted = useRef(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submissionStarted.current) {
      return;
    }
    submissionStarted.current = true;
    setSubmitting(true);
    const form = event.currentTarget;
    try {
      const response = await fetch(form.action, { method: "POST", body: new FormData(form) });
      window.location.assign(response.url);
    } catch {
      submissionStarted.current = false;
      setSubmitting(false);
      toast.error(messages.errorToast);
    }
  }

  return (
    <Dialog>
      <DialogTrigger render={<Button size="sm" className={triggerClassName} />}>{messages.approve}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{messages.approve2}{userName}</DialogTitle>
          <DialogDescription>{messages.confirm}</DialogDescription>
        </DialogHeader>
        <form action={`/api/admin/system/users/${userId}/approve`} method="POST" onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor={`studentId-${userId}`}>{messages.studentId}</Label>
            <Input
              id={`studentId-${userId}`}
              name="studentId"
              inputMode="numeric"
              maxLength={STUDENT_ID_LENGTH}
              defaultValue={defaultStudentId}
              required
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={`fullName-${userId}`}>{messages.copy}</Label>
            <Input id={`fullName-${userId}`} name="fullName" defaultValue={userName} />
          </div>
          <DialogFooter>
            <Button type="submit" className="w-full" disabled={submitting}>
              {submitting ? messages.loading : messages.confirm2}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
