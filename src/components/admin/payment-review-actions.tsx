"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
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
import { Textarea } from "@/components/ui/textarea";
import { satangToBaht } from "@/lib/validation/amount";

export function PaymentReviewActions({
  paymentId,
  netAmountDueSatang,
  suggestedPaidAmountSatang,
}: {
  paymentId: string;
  netAmountDueSatang: number;
  suggestedPaidAmountSatang: number | null;
}) {
  const router = useRouter();
  const [approveOpen, setApproveOpen] = useState(false);
  const [paidAmountBaht, setPaidAmountBaht] = useState(
    String(satangToBaht(suggestedPaidAmountSatang ?? netAmountDueSatang))
  );
  const [note, setNote] = useState("");
  const [rejectionReason, setRejectionReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const mismatch = Number.parseFloat(paidAmountBaht) * 100 !== netAmountDueSatang;

  async function approve() {
    const amount = Number.parseFloat(paidAmountBaht);
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error("กรุณากรอกยอดที่จ่ายจริงให้ถูกต้อง");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`/api/admin/payments/${paymentId}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paidAmountBaht: amount, note: note.trim() || null }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        toast.error(data.error ?? "อนุมัติไม่สำเร็จ");
        return;
      }
      toast.success("อนุมัติการชำระเงินแล้ว");
      setApproveOpen(false);
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  async function reject() {
    if (rejectionReason.trim() === "") {
      toast.error("กรุณาระบุเหตุผลที่ปฏิเสธ");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`/api/admin/payments/${paymentId}/reject`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rejectionReason: rejectionReason.trim() }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        toast.error(data.error ?? "ปฏิเสธไม่สำเร็จ");
        return;
      }
      toast.success("ปฏิเสธรายการแล้ว");
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex gap-2">
      <Dialog open={approveOpen} onOpenChange={setApproveOpen}>
        <DialogTrigger render={<Button size="sm" />}>อนุมัติ</DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>อนุมัติการชำระเงิน</DialogTitle>
            <DialogDescription>ยอดที่ต้องจ่าย {satangToBaht(netAmountDueSatang)} บาท</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="approve-amount">ยอดที่จ่ายจริง (บาท)</Label>
              <Input
                id="approve-amount"
                type="number"
                min="0"
                step="0.01"
                value={paidAmountBaht}
                onChange={(e) => setPaidAmountBaht(e.target.value)}
              />
              {mismatch && (
                <p className="text-xs text-destructive">ยอดนี้ไม่ตรงกับยอดที่ต้องจ่าย ระบบจะบันทึกส่วนต่างเป็นเครดิต/หนี้อัตโนมัติ</p>
              )}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="approve-note">หมายเหตุ (ถ้ามี)</Label>
              <Textarea id="approve-note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
            </div>
          </div>
          <DialogFooter>
            <Button onClick={approve} disabled={submitting} className="w-full">
              {submitting ? "กำลังบันทึก..." : "ยืนยันอนุมัติ"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog>
        <AlertDialogTrigger render={<Button size="sm" variant="destructive" />}>ปฏิเสธ</AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>ปฏิเสธสลิปนี้</AlertDialogTitle>
            <AlertDialogDescription>สมาชิกจะเห็นเหตุผลนี้และสามารถส่งสลิปใหม่ได้</AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="reject-reason">เหตุผล</Label>
            <Textarea
              id="reject-reason"
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
              placeholder="เช่น ยอดโอนไม่ตรง หรือสลิปไม่ชัดเจน"
              rows={3}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
            <AlertDialogAction onClick={reject} disabled={submitting}>
              ยืนยันปฏิเสธ
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
