"use client";

import { useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export function RejectUserDialog({ userId, userName, triggerClassName }: { userId: string; userName: string; triggerClassName?: string }) {
  const [submitting, setSubmitting] = useState(false);
  const submissionStarted = useRef(false);
  const reasonRef = useRef<HTMLTextAreaElement>(null);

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
      toast.error("เชื่อมต่อไม่สำเร็จ กรุณาลองใหม่");
    }
  }

  return (
    <Dialog>
      <DialogTrigger render={<Button size="sm" variant="destructive" className={triggerClassName} />}>ปฏิเสธคำขอ…</DialogTrigger>
      <DialogContent initialFocus={reasonRef} showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>ปฏิเสธ {userName}</DialogTitle>
          <DialogDescription>กรอกเหตุผลก่อนยืนยัน ผู้ใช้จะเห็นข้อความนี้และส่งรหัสนักศึกษาใหม่ได้</DialogDescription>
        </DialogHeader>
        <form action={`/api/admin/system/users/${userId}/reject`} method="POST" onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor={`reason-${userId}`}>เหตุผล</Label>
            <Textarea ref={reasonRef} id={`reason-${userId}`} name="reason" required placeholder="เช่น รหัสนักศึกษาไม่ตรงกับข้อมูล" />
          </div>
          <DialogFooter className="flex-col">
            <DialogClose render={<Button type="button" variant="outline" />}>ยกเลิก</DialogClose>
            <Button type="submit" variant="destructive" className="w-full sm:w-auto" disabled={submitting}>
              {submitting ? "กำลังปฏิเสธ…" : "ยืนยันปฏิเสธ"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
