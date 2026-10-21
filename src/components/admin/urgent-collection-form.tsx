"use client";

import { useRef, useState } from "react";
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
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { DateInput } from "@/components/ui/date-input";
import { Label } from "@/components/ui/label";
import { MoneyAmount } from "@/components/ui/money-amount";
import { Textarea } from "@/components/ui/textarea";
import { formatAdminDateInputValue } from "@/components/admin/admin-date-format";
import { TIMEZONE } from "@/lib/constants";
import { bahtToSatang, isValidPositiveAmountBaht } from "@/lib/validation/amount";

type PreviewResult = {
  memberCount: number;
  totalAmountSatang: number;
  emailPreview: { subject: string; body: string };
};

function defaultDueDate(daysFromToday: number): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "0";
  const date = new Date(Date.UTC(Number(part("year")), Number(part("month")) - 1, Number(part("day")) + daysFromToday));
  return date.toISOString().slice(0, 10);
}

export function UrgentCollectionForm({
  cohortCode,
  defaultUrgentDueBehavior,
  expectedMemberCount,
}: {
  cohortCode: string;
  defaultUrgentDueBehavior: "today" | "tomorrow";
  expectedMemberCount: number;
}) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [reason, setReason] = useState("");
  const [amountBaht, setAmountBaht] = useState("");
  const [amountError, setAmountError] = useState("");
  const [dueDate, setDueDate] = useState(() => defaultDueDate(defaultUrgentDueBehavior === "tomorrow" ? 1 : 0));
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [creating, setCreating] = useState(false);
  const amountRef = useRef<HTMLInputElement>(null);
  const amountNumber = Number(amountBaht);
  const expectedAmountSatang = isValidPositiveAmountBaht(amountNumber)
    ? bahtToSatang(amountNumber)
    : null;
  const expectedTotalSatang = expectedAmountSatang == null
    ? null
    : expectedAmountSatang * expectedMemberCount;

  async function handlePreview(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!Number.isFinite(Number(amountBaht)) || Number(amountBaht) <= 0) {
      setAmountError("กรุณากรอกจำนวนเงินต่อคนมากกว่า 0 บาท");
      amountRef.current?.focus();
      return;
    }
    setAmountError("");
    setLoadingPreview(true);
    try {
      const res = await fetch(`/api/admin/${cohortCode}/collections/urgent/preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, reason, amountBaht, dueDate }),
      });
      const data = await res.json() as { error?: string };
      if (!res.ok) {
        const message = data.error ?? "ตรวจสอบข้อมูลไม่สำเร็จ";
        if (/จำนวนเงิน|ยอดเงิน|เงินต่อคน/.test(message)) {
          setAmountError(message);
          amountRef.current?.focus();
        } else {
          toast.error(message);
        }
        return;
      }
      setPreview(data as PreviewResult);
      setConfirmOpen(true);
    } catch {
      toast.error("เกิดข้อผิดพลาด กรุณาลองใหม่");
    } finally {
      setLoadingPreview(false);
    }
  }

  async function handleConfirm() {
    setCreating(true);
    try {
      const res = await fetch(`/api/admin/${cohortCode}/collections/urgent`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, reason, amountBaht, dueDate }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "สร้างรายการเก็บเงินไม่สำเร็จ");
        return;
      }
      toast.success(`สร้างรายการเก็บเงินสำเร็จ (${data.memberCount} คน)`);
      setConfirmOpen(false);
      router.push(`/admin/${cohortCode}/collections/${data.collectionId}`);
    } catch {
      toast.error("เกิดข้อผิดพลาด กรุณาลองใหม่");
    } finally {
      setCreating(false);
    }
  }

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>สร้างรายการเก็บเงินด่วน</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handlePreview} className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="urgent-title">หัวข้อรายการ</Label>
              <Input id="urgent-title" value={title} onChange={(e) => setTitle(e.target.value)} required />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="urgent-reason">เหตุผล</Label>
              <Textarea id="urgent-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} required />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="urgent-amount">จำนวนเงินต่อคน (฿)</Label>
              <Input
                id="urgent-amount"
                ref={amountRef}
                type="number"
                step="0.01"
                min="0.01"
                value={amountBaht}
                onChange={(e) => {
                  setAmountBaht(e.target.value);
                  setAmountError("");
                }}
                onInvalid={() => setAmountError("กรุณากรอกจำนวนเงินต่อคนมากกว่า 0 บาท")}
                aria-invalid={Boolean(amountError)}
                aria-describedby={amountError ? "urgent-amount-error" : undefined}
                required
              />
              <div
                aria-live="polite"
                data-expected-member-count={expectedMemberCount}
                data-expected-total-satang={expectedTotalSatang == null ? "" : expectedTotalSatang}
                className="grid grid-cols-2 gap-2 rounded-md bg-muted/50 px-3 py-2 text-caption text-subtle-foreground"
              >
                <span>คาดว่าจะเก็บจาก <span className="font-medium text-foreground">{expectedMemberCount.toLocaleString("th-TH")} คน</span></span>
                <span className="text-right">
                  {expectedTotalSatang == null || !Number.isSafeInteger(expectedTotalSatang)
                    ? "ยอดรวมจะแสดงเมื่อกรอกจำนวนเงิน"
                    : <>ยอดรวม <MoneyAmount satang={expectedTotalSatang} className="font-medium text-foreground" /></>}
                </span>
              </div>
              {amountError && <p id="urgent-amount-error" role="alert" className="text-body-sm text-destructive">{amountError}</p>}
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="urgent-due-date">วันครบกำหนด</Label>
              <DateInput
                id="urgent-due-date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                required
              />
            </div>
            <Button type="submit" disabled={loadingPreview}>
              ตรวจสอบก่อนสร้างรายการ
            </Button>
          </form>
        </CardContent>
      </Card>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>ยืนยันสร้างรายการเก็บเงินด่วน?</AlertDialogTitle>
            <AlertDialogDescription>
              การยืนยันจะสร้างรายการเก็บเงินทันทีและส่งอีเมลแจ้งสมาชิกที่มียอดต้องจ่าย
            </AlertDialogDescription>
          </AlertDialogHeader>
          {/*
            The email preview renders an admin-editable template of unbounded length, so
            this region scrolls on its own — otherwise a long body pushes the confirm/cancel
            footer past the bottom of the viewport and the dialog can't be completed.
          */}
          {preview && (
            <div className="flex max-h-[50vh] flex-col gap-3 overflow-y-auto text-sm">
              <div className="grid grid-cols-2 gap-2 rounded-lg border p-3">
                <span className="text-muted-foreground">จำนวนสมาชิก</span>
                <span className="text-right font-medium">{preview.memberCount} คน</span>
                <span className="text-muted-foreground">ยอดรวมตั้งต้น (ก่อนหักเครดิตและบวกยอดค้าง)</span>
                <span className="text-right font-medium">
                  <MoneyAmount satang={preview.totalAmountSatang} />
                </span>
                <span className="text-muted-foreground">วันครบกำหนด</span>
                <span className="text-right font-medium">{formatAdminDateInputValue(dueDate)}</span>
              </div>
              <div className="flex flex-col gap-1 rounded-lg border bg-muted/30 p-3">
                <p className="font-medium">ตัวอย่างอีเมล</p>
                <p className="font-semibold">{preview.emailPreview.subject}</p>
                <p className="whitespace-pre-wrap text-muted-foreground">{preview.emailPreview.body}</p>
              </div>
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleConfirm()} disabled={creating}>
              ยืนยันสร้างรายการ
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
