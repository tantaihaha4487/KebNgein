"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CalendarRangeIcon, EyeIcon } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader><CardTitle>ปีการศึกษาปัจจุบัน</CardTitle><CardDescription>ระบบใช้ปี พ.ศ. นี้คำนวณชั้นปีของทุกรุ่น</CardDescription></CardHeader>
        <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-end">
          <div className="flex flex-1 flex-col gap-2"><Label>ปีการศึกษาที่ตั้งอยู่</Label><p className="font-heading text-h1 font-bold text-foreground">พ.ศ. {currentYear}</p></div>
          <div className="flex min-w-48 flex-col gap-2"><Label htmlFor="next-academic-year">ปีการศึกษาใหม่</Label><Input id="next-academic-year" value={year} onChange={(event) => { setYear(event.target.value.replace(/\D/g, "").slice(0, 4)); setPreview(null); }} inputMode="numeric" maxLength={4} aria-invalid={!validYear} /></div>
          <Button disabled={!validYear || !changing || busy} onClick={() => request("preview")}><EyeIcon aria-hidden />แสดงตัวอย่าง</Button>
        </CardContent>
      </Card>

      {error && <p role="alert" className="text-body-sm text-destructive">{error}</p>}
      {preview !== null && <Card>
        <CardHeader><CardTitle>ตรวจสอบการเปลี่ยนแปลง</CardTitle><CardDescription>ชั้นปีของรุ่นที่ยังเปิดใช้งานจะเปลี่ยนจากปีเดิมเป็นปีใหม่ การแก้ไขย้อนหลังทำได้ด้วยการยืนยันแบบเดียวกัน</CardDescription></CardHeader>
        <CardContent className="flex flex-col gap-4">
          {preview.length === 0 ? <EmptyState icon={CalendarRangeIcon} title="ไม่มีรุ่นที่เปิดใช้งาน" description="ปีการศึกษาจะถูกบันทึก แต่ไม่มีป้ายรุ่นที่เปลี่ยนตาม" /> : <Table><TableHeader><TableRow><TableHead>รุ่น</TableHead><TableHead>ก่อน</TableHead><TableHead>หลัง</TableHead></TableRow></TableHeader><TableBody>{preview.map((row) => <TableRow key={row.groupId}><TableCell>{row.cohortCode}</TableCell><TableCell>{row.labelBefore}</TableCell><TableCell className="font-medium">{row.labelAfter}</TableCell></TableRow>)}</TableBody></Table>}
          <div className="flex justify-end"><Button disabled={!changing || busy} onClick={() => { setTypedYear(""); setConfirmOpen(true); }}>ยืนยันปีการศึกษาใหม่</Button></div>
        </CardContent>
      </Card>}

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>ยืนยันเปลี่ยนปีการศึกษาเป็น พ.ศ. {year}?</AlertDialogTitle><AlertDialogDescription>กรอกปีใหม่อีกครั้งเพื่อยืนยัน รุ่นที่เก็บถาวรจะไม่อยู่ในตัวอย่างนี้</AlertDialogDescription></AlertDialogHeader>
          <div className="flex flex-col gap-2"><Label htmlFor="confirm-academic-year">พิมพ์ปีการศึกษาใหม่</Label><Input id="confirm-academic-year" value={typedYear} onChange={(event) => setTypedYear(event.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" maxLength={4} /></div>
          <AlertDialogFooter><AlertDialogCancel>กลับไปตรวจสอบ</AlertDialogCancel><AlertDialogAction disabled={busy || typedYear !== year || !validYear} onClick={() => request("set")}>บันทึกปีการศึกษา</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
