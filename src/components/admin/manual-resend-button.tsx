"use client";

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
        toast.error(data?.error ?? "ส่งแจ้งเตือนซ้ำไม่สำเร็จ");
        return;
      }
      toast.success("เพิ่มอีเมลแจ้งเตือนเข้าคิวแล้ว");
      setOpen(false);
      router.refresh();
    } catch {
      toast.error("เชื่อมต่อไม่สำเร็จ กรุณาลองใหม่อีกครั้ง");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger render={<Button size="sm" variant="outline" /> }>
        <MailIcon aria-hidden />
        ส่งอีเมลแจ้งเตือนอีกครั้ง
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>ส่งอีเมลแจ้งเตือนอีกครั้ง?</AlertDialogTitle>
          <AlertDialogDescription>
            ระบบจะเพิ่มแจ้งเตือนรายการเก็บเงินนี้เข้าคิวและส่งไปยังอีเมลของสมาชิกอีกครั้ง
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={submitting}>ยกเลิก</AlertDialogCancel>
          <AlertDialogAction onClick={resend} disabled={submitting}>
            {submitting && <Loader2Icon className="animate-spin" aria-hidden />}
            ยืนยันส่งซ้ำ
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
