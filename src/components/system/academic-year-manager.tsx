"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowRightIcon, CalendarRangeIcon, EyeIcon, TriangleAlertIcon } from "lucide-react";
import { DataPanel } from "@/components/admin-ui/data-panel";
import { StepRail } from "@/components/admin-ui/step-rail";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CohortMonogram } from "@/components/admin-ui/cohort-monogram";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type Preview = { groupId: string; cohortCode: string; labelBefore: string; labelAfter: string };

export function AcademicYearManager({ currentYear }: { currentYear: number }) {
  const router = useRouter();
  const [year, setYear] = useState(String(currentYear + 1));
  const [typedYear, setTypedYear] = useState("");
  const [preview, setPreview] = useState<Preview[] | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function request(action: "preview" | "set") {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/system/academic-year", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, year: Number(year) }),
      });
      const data = await response.json() as { error?: string; preview?: Preview[]; currentAcademicYear?: number };
      if (!response.ok) throw new Error(data.error ?? "บันทึกปีการศึกษาไม่สำเร็จ");
      if (action === "preview") {
        setPreview(data.preview ?? []);
        setTypedYear("");
      } else {
        toast.success(`ตั้งปีการศึกษาเป็น พ.ศ. ${data.currentAcademicYear} แล้ว`);
        setConfirmOpen(false);
        router.refresh();
      }
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "ดำเนินการไม่สำเร็จ";
      setError(message);
      if (action === "set") toast.error(message);
    } finally {
      setBusy(false);
    }
  }

  const validYear = /^\d{4}$/.test(year) && Number(year) >= 2500 && Number(year) <= 2700;
  const changing = Number(year) !== currentYear;
  const direction = Number(year) < currentYear ? "past" : Number(year) > currentYear + 1 ? "ahead" : null;
  const directionWarning = validYear ? direction : null;
  const currentStep = confirmOpen ? "confirm" : preview === null ? "year" : "preview";

  return (
    <div className="flex flex-col gap-5">
      <StepRail steps={[{ id: "year", label: "เลือกปี" }, { id: "preview", label: "ตรวจสอบป้ายรุ่น" }, { id: "confirm", label: "ยืนยัน" }]} current={currentStep} completed={preview !== null ? ["year"] : []} />
      {error && <Alert variant="destructive"><TriangleAlertIcon aria-hidden /><div><AlertTitle>การเปลี่ยนปีการศึกษาไม่สำเร็จ</AlertTitle><AlertDescription>{error}</AlertDescription></div></Alert>}

      <section className="overflow-hidden rounded-md bg-card shadow-md" aria-labelledby="current-academic-year-title">
        <div className="grid items-center gap-6 p-5 @2xl/page:grid-cols-[minmax(0,1fr)_auto] @2xl/page:p-7">
          <div><p id="current-academic-year-title" className="text-caption font-medium text-subtle-foreground">ปีการศึกษาปัจจุบัน</p><p className="mt-1 font-heading text-display text-foreground">พ.ศ. {currentYear}</p><p className="mt-1 text-body-sm text-subtle-foreground">ระบบใช้ปี พ.ศ. นี้คำนวณชั้นปีของทุกรุ่น</p></div>
          <div className="grid gap-3 @2xl/page:grid-cols-[12rem_auto] @2xl/page:items-end">
            <div className="flex flex-col gap-2"><Label htmlFor="next-academic-year">ปีการศึกษาใหม่</Label><Input id="next-academic-year" className="font-money tabular-nums" value={year} onChange={(event) => { setYear(event.target.value.replace(/\D/g, "").slice(0, 4)); setPreview(null); }} inputMode="numeric" maxLength={4} aria-invalid={!validYear} /></div>
            <Button className="min-h-11" disabled={!validYear || !changing || busy} onClick={() => request("preview")}><EyeIcon aria-hidden />แสดงตัวอย่าง</Button>
            <div aria-live="polite" aria-atomic="true" className="min-h-16 @2xl/page:col-span-2">
              {directionWarning === "past" && <Alert className="border-warning/30 bg-warning/[0.06] text-warning-foreground"><TriangleAlertIcon aria-hidden /><AlertDescription className="text-warning-foreground">กำลังแก้ปีย้อนหลัง — ป้ายรุ่นจะลดชั้นปี</AlertDescription></Alert>}
              {directionWarning === "ahead" && <Alert className="border-primary/20 bg-primary/[0.04]"><CalendarRangeIcon aria-hidden /><AlertDescription>กำลังข้ามมากกว่า 1 ปี</AlertDescription></Alert>}
            </div>
          </div>
        </div>
      </section>

      {preview !== null && <DataPanel title="ตรวจสอบการเปลี่ยนแปลง" description="ชั้นปีของรุ่นที่ยังเปิดใช้งานจะเปลี่ยนจากปีเดิมเป็นปีใหม่ การแก้ไขย้อนหลังทำได้ด้วยการยืนยันแบบเดียวกัน" footer={<div className="flex justify-end"><Button className="w-full sm:w-auto" disabled={!changing || busy} onClick={() => { setTypedYear(""); setConfirmOpen(true); }}>ยืนยันปีการศึกษาใหม่</Button></div>}>
        {preview.length === 0 ? <div className="px-4 pb-5 sm:px-6"><EmptyState icon={CalendarRangeIcon} title="ไม่มีรุ่นที่เปิดใช้งาน" description="ปีการศึกษาจะถูกบันทึก แต่ไม่มีป้ายรุ่นที่เปลี่ยนตาม" /></div> : <Table><TableHeader><TableRow><TableHead>รุ่น</TableHead><TableHead>ก่อน</TableHead><TableHead aria-label="การเปลี่ยนแปลง" /><TableHead>หลัง</TableHead></TableRow></TableHeader><TableBody>{preview.map((row) => <TableRow key={row.groupId}><TableCell><div className="flex items-center gap-3"><CohortMonogram code={row.cohortCode} size="sm" /><span className="font-medium">รุ่น {row.cohortCode}</span></div></TableCell><TableCell className="text-subtle-foreground">{row.labelBefore}</TableCell><TableCell><ArrowRightIcon className="size-4 shrink-0 text-subtle-foreground" aria-hidden /></TableCell><TableCell className="font-medium text-foreground">{row.labelAfter}</TableCell></TableRow>)}</TableBody></Table>}
      </DataPanel>}

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>ยืนยันเปลี่ยนปีการศึกษาเป็น พ.ศ. {year}?</AlertDialogTitle><AlertDialogDescription>กรอกปีใหม่อีกครั้งเพื่อยืนยัน รุ่นที่เก็บถาวรจะไม่อยู่ในตัวอย่างนี้</AlertDialogDescription></AlertDialogHeader>
          <div className="flex flex-col gap-2"><Label htmlFor="confirm-academic-year">พิมพ์ปีการศึกษาใหม่</Label><Input id="confirm-academic-year" className="text-center font-money text-h3 tabular-nums" value={typedYear} onChange={(event) => setTypedYear(event.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" maxLength={4} /></div>
          <AlertDialogFooter><AlertDialogCancel>กลับไปตรวจสอบ</AlertDialogCancel><AlertDialogAction disabled={busy || typedYear !== year || !validYear} onClick={() => request("set")}>บันทึกปีการศึกษา</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
