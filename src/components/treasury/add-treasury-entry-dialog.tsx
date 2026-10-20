"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DateInput } from "@/components/ui/date-input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { ArrowDownLeftIcon, ArrowUpRightIcon, FileImageIcon, Loader2Icon, UploadCloudIcon, XIcon } from "lucide-react";
import { RECEIPT_ACCEPTED_MIME_TYPES, RECEIPT_MAX_SIZE_BYTES, SLIP_MAX_SIZE_MB, TIMEZONE, type TreasuryEntryType } from "@/lib/constants";
import { cn } from "@/lib/utils";

function todayInBangkok() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function AddTreasuryEntryDialog({ entryType, cohortCode }: { entryType: TreasuryEntryType; cohortCode: string }) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [amountBaht, setAmountBaht] = useState("");
  const [occurredOn, setOccurredOn] = useState(todayInBangkok);
  const [note, setNote] = useState("");
  const [receipt, setReceipt] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const heading = entryType === "expense" ? "เพิ่มรายจ่าย" : "เพิ่มรายรับ";
  const accept = useMemo(() => RECEIPT_ACCEPTED_MIME_TYPES.join(","), []);

  function clearReceipt() {
    setReceipt(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function chooseReceipt(file: File | null) {
    if (!file) return;
    if (file.size > RECEIPT_MAX_SIZE_BYTES) {
      toast.error(`ไฟล์ใหญ่เกิน ${SLIP_MAX_SIZE_MB} MB กรุณาเลือกรูปที่เล็กกว่านี้`);
      clearReceipt();
      return;
    }
    setReceipt(file);
  }

  function reset() {
    setTitle("");
    setAmountBaht("");
    setOccurredOn(todayInBangkok());
    setNote("");
    clearReceipt();
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!title.trim() || !amountBaht || !occurredOn) {
      toast.error("กรุณากรอกข้อมูลที่จำเป็นให้ครบถ้วน");
      return;
    }

    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.set("entryType", entryType);
      formData.set("title", title);
      formData.set("amountBaht", amountBaht);
      formData.set("occurredOn", occurredOn);
      if (note.trim()) formData.set("note", note);
      if (receipt) formData.set("receipt", receipt);

      const response = await fetch(`/api/admin/${cohortCode}/treasury/entries`, { method: "POST", body: formData });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!response.ok || !data?.ok) {
        toast.error(
          data?.error ??
            (response.status === 413
              ? `ไฟล์ใหญ่เกิน ${SLIP_MAX_SIZE_MB} MB กรุณาเลือกรูปที่เล็กกว่านี้`
              : "บันทึกรายการไม่สำเร็จ")
        );
        return;
      }

      toast.success(`บันทึก${entryType === "expense" ? "รายจ่าย" : "รายรับ"}เรียบร้อย`);
      reset();
      setOpen(false);
      router.refresh();
    } catch {
      toast.error("เชื่อมต่อไม่สำเร็จ กรุณาลองใหม่อีกครั้ง");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant={entryType === "expense" ? "outline" : "default"} />}>
        {entryType === "expense" ? <ArrowDownLeftIcon aria-hidden /> : <ArrowUpRightIcon aria-hidden />}
        {heading}
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100vh-2rem)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{heading}</DialogTitle>
          <DialogDescription>บันทึกรายการลงกองกลาง รายการที่บันทึกแล้วจะยกเลิกได้แต่ลบไม่ได้</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor={`treasury-title-${entryType}`}>ชื่อรายการ</Label>
            <Input id={`treasury-title-${entryType}`} value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} required />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor={`treasury-amount-${entryType}`}>จำนวนเงิน (฿)</Label>
              <Input id={`treasury-amount-${entryType}`} type="number" min="0.01" step="0.01" inputMode="decimal" value={amountBaht} onChange={(event) => setAmountBaht(event.target.value)} className="font-money" required />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor={`treasury-date-${entryType}`}>วันที่รายการ</Label>
              <DateInput id={`treasury-date-${entryType}`} value={occurredOn} max={todayInBangkok()} onChange={(event) => setOccurredOn(event.target.value)} required />
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={`treasury-note-${entryType}`}>หมายเหตุ (ถ้ามี)</Label>
            <Textarea id={`treasury-note-${entryType}`} value={note} onChange={(event) => setNote(event.target.value)} maxLength={1000} rows={3} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={`treasury-receipt-${entryType}`}>ใบเสร็จ (ถ้ามี)</Label>
            <div
              onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => { event.preventDefault(); setDragging(false); chooseReceipt(event.dataTransfer.files?.[0] ?? null); }}
              className={cn("relative flex flex-col items-center justify-center gap-2 rounded-md border-2 border-dashed px-4 py-6 text-center", dragging ? "border-accent bg-accent/5" : "border-border bg-secondary/40")}
            >
              <Input
                ref={fileInputRef}
                id={`treasury-receipt-${entryType}`}
                type="file"
                accept={accept}
                onChange={(event) => chooseReceipt(event.target.files?.[0] ?? null)}
                className="absolute inset-0 size-full cursor-pointer border-0 bg-transparent opacity-0"
              />
              <UploadCloudIcon className="size-6 text-subtle-foreground" aria-hidden />
              <span className="text-body-sm font-medium">ลากรูปมาวาง หรือแตะเพื่อเลือกไฟล์</span>
              <span className="text-caption text-subtle-foreground">JPEG, PNG หรือ WebP ไม่เกิน {SLIP_MAX_SIZE_MB} MB</span>
            </div>
            {receipt && (
              <div className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2">
                <span className="flex min-w-0 items-center gap-2 text-body-sm"><FileImageIcon className="size-4 shrink-0" aria-hidden /><span className="truncate">{receipt.name}</span></span>
                <Button type="button" variant="ghost" size="icon-sm" onClick={clearReceipt}><XIcon aria-hidden /><span className="sr-only">ลบใบเสร็จ</span></Button>
              </div>
            )}
          </div>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" />} disabled={submitting}>ยกเลิก</DialogClose>
            <Button type="submit" disabled={submitting}>
              {submitting ? <><Loader2Icon className="animate-spin" aria-hidden />กำลังบันทึก...</> : heading}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
