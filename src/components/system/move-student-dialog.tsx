"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowRightLeftIcon, CircleAlertIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { MoneyAmount } from "@/components/ui/money-amount";
import { PaymentStatusBadge } from "@/components/ui/status-badge";
import type { CohortAdminRow } from "@/components/system/cohort-manager";

type Preview = {
  allowed: boolean;
  blockers: {
    balanceSatang: number;
    openPayments: Array<{ paymentId: string; collectionTitle: string; status: "unpaid" | "rejected" | "pending_review"; href: string; dueDate: string }>;
  };
};

export function MoveStudentDialog({ studentRecordId, studentName, currentGroupId, cohorts }: {
  studentRecordId: string;
  studentName: string;
  currentGroupId: string;
  cohorts: CohortAdminRow[];
}) {
  const router = useRouter();
  const targets = cohorts.filter((cohort) => cohort.status === "active" && cohort.id !== currentGroupId);
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [targetGroupId, setTargetGroupId] = useState(targets[0]?.id ?? "");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);

  async function inspect() {
    if (!targetGroupId) return;
    setBusy(true);
    setPreview(null);
    try {
      const response = await fetch(`/api/admin/system/students/${studentRecordId}/move?targetGroupId=${encodeURIComponent(targetGroupId)}`);
      const data = await response.json() as Preview & { error?: string };
      if (!response.ok) throw new Error(data.error ?? "ตรวจสอบเงื่อนไขการย้ายไม่สำเร็จ");
      setPreview(data);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "ตรวจสอบเงื่อนไขการย้ายไม่สำเร็จ");
    } finally { setBusy(false); }
  }

  async function move() {
    setBusy(true);
    try {
      const response = await fetch(`/api/admin/system/students/${studentRecordId}/move`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ targetGroupId }),
      });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error ?? "ย้ายรุ่นไม่สำเร็จ");
      toast.success("ย้ายรุ่นนักศึกษาแล้ว");
      setConfirm(false);
      setOpen(false);
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "ย้ายรุ่นไม่สำเร็จ");
    } finally { setBusy(false); }
  }

  return <>
    <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (!next) setPreview(null); }}>
      <DialogTrigger render={<Button size="sm" variant="outline" disabled={targets.length === 0} />}><ArrowRightLeftIcon aria-hidden />ย้ายรุ่น</DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>ย้าย {studentName} ไปอีกรุ่น</DialogTitle><DialogDescription>สมาชิกต้องมียอดเครดิต/หนี้เป็น 0 บาท และไม่มีรายการที่ยังไม่ชำระหรือรอตรวจสอบ</DialogDescription></DialogHeader>
        {targets.length === 0 ? <Alert><CircleAlertIcon aria-hidden /><div><AlertTitle>ไม่มีรุ่นปลายทางที่เปิดใช้งาน</AlertTitle><AlertDescription>สร้างรุ่นใหม่หรือเปิดใช้งานรุ่นเดิมก่อน</AlertDescription></div></Alert> : <>
          <div className="flex flex-col gap-2"><Label htmlFor={`move-cohort-${studentRecordId}`}>รุ่นปลายทาง</Label><select id={`move-cohort-${studentRecordId}`} value={targetGroupId} onChange={(event) => { setTargetGroupId(event.target.value); setPreview(null); }} className="h-11 rounded-md border border-input bg-card px-3 text-base outline-none focus-visible:ring-3 focus-visible:ring-ring/25 md:text-body-sm">{targets.map((cohort) => <option key={cohort.id} value={cohort.id}>รุ่น {cohort.cohortCode}{cohort.nickname ? ` · ${cohort.nickname}` : ""}</option>)}</select></div>
          {preview && <div className="flex flex-col gap-4 rounded-md border border-border p-4">
            <div className="flex items-center justify-between gap-3"><span className="text-body-sm">ยอดเครดิต/หนี้</span><MoneyAmount satang={preview.blockers.balanceSatang} /></div>
            {preview.blockers.openPayments.length > 0 ? <div><p className="mb-2 text-body-sm font-medium">รายการที่ยังเปิดอยู่</p><ul className="flex flex-col gap-3">{preview.blockers.openPayments.map((payment) => <li key={payment.paymentId} className="flex flex-col gap-1 border-t pt-3"><Link href={payment.href} className="min-h-11 content-center text-body-sm text-accent underline underline-offset-2">{payment.collectionTitle} <span className="font-mono text-caption">({payment.paymentId.slice(-8)})</span></Link><PaymentStatusBadge status={payment.status} dueDate={new Date(payment.dueDate)} /></li>)}</ul></div> : <p className="text-body-sm text-success-foreground">ไม่มีรายการชำระเงินที่ยังเปิดอยู่</p>}
            <p className={preview.allowed ? "text-body-sm text-success-foreground" : "text-body-sm text-destructive"}>{preview.allowed ? "ย้ายได้" : "ยังย้ายไม่ได้ — แก้รายการค้างข้างต้นก่อน"}</p>
          </div>}
          <DialogFooter className="sm:flex-row"><Button variant="outline" onClick={inspect} disabled={busy || !targetGroupId}>ตรวจสอบเงื่อนไข</Button><Button disabled={busy || !preview?.allowed} onClick={() => setConfirm(true)}>ยืนยันการย้าย</Button></DialogFooter>
        </>}
      </DialogContent>
    </Dialog>
    <AlertDialog open={confirm} onOpenChange={setConfirm}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>ยืนยันย้าย {studentName}?</AlertDialogTitle><AlertDialogDescription>ประวัติการชำระเงินจะคงอยู่กับรุ่นเดิม และสมาชิกจะถูกรวมในรายการใหม่ของรุ่นปลายทาง</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>กลับไปตรวจสอบ</AlertDialogCancel><AlertDialogAction disabled={busy || !preview?.allowed} onClick={move}>ยืนยันย้ายรุ่น</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </>;
}
