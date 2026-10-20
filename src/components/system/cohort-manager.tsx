"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArchiveIcon, PencilIcon, PlusIcon, RotateCcwIcon } from "lucide-react";
import { CohortBadge } from "@/components/cohort/cohort-badge";
import { CohortStateBadge } from "@/components/system/cohort-state-badge";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime } from "@/lib/format-date";

export type CohortAdminRow = {
  id: string;
  cohortCode: string;
  nickname: string | null;
  status: "active" | "archived";
  members: number;
  groupAdmins: number;
};

type CyclePreview = { cycleId: string; name: string; nextRunAt: string };

function previewLabel(code: string, nickname: string, academicYear: number) {
  if (!/^\d{2}$/.test(code)) return "รุ่น 00 · ยังไม่เริ่มปี 1";
  const yearLevel = academicYear - (2500 + Number(code)) + 1;
  const year = yearLevel <= 0 ? "ยังไม่เริ่มปี 1" : yearLevel >= 5 ? "ปี 5+" : `ปี ${yearLevel}`;
  return `รุ่น ${code} · ${year}${nickname.trim() ? ` · ${nickname.trim()}` : ""}`;
}

export function CohortManager({ cohorts, academicYear }: { cohorts: CohortAdminRow[]; academicYear: number }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [nickname, setNickname] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<CohortAdminRow | null>(null);
  const [rename, setRename] = useState("");
  const [target, setTarget] = useState<CohortAdminRow | null>(null);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [cycles, setCycles] = useState<CyclePreview[]>([]);
  const [loading, setLoading] = useState(false);

  const active = cohorts.filter((cohort) => cohort.status === "active");
  const archived = cohorts.filter((cohort) => cohort.status === "archived");
  const liveLabel = useMemo(() => previewLabel(code, nickname, academicYear), [code, nickname, academicYear]);

  async function saveJson(url: string, method: string, body: object) {
    setLoading(true);
    try {
      const response = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error ?? "บันทึกไม่สำเร็จ");
      toast.success("บันทึกข้อมูลรุ่นแล้ว");
      setCreateOpen(false);
      setEditing(null);
      setArchiveOpen(false);
      setTarget(null);
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "บันทึกไม่สำเร็จ");
    } finally {
      setLoading(false);
    }
  }

  async function openArchive(cohort: CohortAdminRow) {
    setTarget(cohort);
    setCycles([]);
    setArchiveOpen(true);
    setLoading(true);
    try {
      const response = await fetch(`/api/admin/system/cohorts/${cohort.id}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "preview_archive" }),
      });
      const data = await response.json() as { error?: string; activeCycles?: CyclePreview[] };
      if (!response.ok) throw new Error(data.error ?? "โหลดรอบเก็บเงินไม่สำเร็จ");
      setCycles(data.activeCycles ?? []);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "โหลดรอบเก็บเงินไม่สำเร็จ");
      setArchiveOpen(false);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex justify-end">
        <Dialog open={createOpen} onOpenChange={setCreateOpen}>
          <DialogTrigger render={<Button />}><PlusIcon aria-hidden />สร้างรุ่น</DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle>สร้างรุ่น</DialogTitle><DialogDescription>กำหนดรหัสตามสองหลักหน้าของรหัสนักศึกษา แล้วใส่ชื่อเล่นได้ตามต้องการ</DialogDescription></DialogHeader>
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-2"><Label htmlFor="cohort-code">รหัสรุ่น</Label><Input id="cohort-code" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 2))} inputMode="numeric" maxLength={2} placeholder="เช่น 68" /></div>
              <div className="flex flex-col gap-2"><Label htmlFor="cohort-nickname">ชื่อเล่น (ไม่บังคับ)</Label><Input id="cohort-nickname" value={nickname} onChange={(event) => setNickname(event.target.value)} placeholder="เช่น รุ่นพี่ใหญ่" /></div>
              <p className="rounded-md bg-muted p-3 text-body-sm" aria-live="polite">ตัวอย่างชื่อรุ่น: {liveLabel}</p>
            </div>
            <DialogFooter><Button className="w-full" disabled={!/^\d{2}$/.test(code) || loading} onClick={() => saveJson("/api/admin/system/cohorts", "POST", { cohortCode: code, nickname })}>สร้างรุ่น</Button></DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <Card>
        <CardHeader><CardTitle>รุ่นที่เปิดใช้งาน ({active.length})</CardTitle></CardHeader>
        <CardContent>
          {active.length === 0 ? <EmptyState icon={PlusIcon} title="ยังไม่มีรุ่นที่เปิดใช้งาน" description="สร้างรุ่นก่อนเริ่มจัดการรายชื่อนักศึกษาและรายการเก็บเงิน" /> : (
            <CohortTable cohorts={active} academicYear={academicYear} onRename={(cohort) => { setEditing(cohort); setRename(cohort.nickname ?? ""); }} onArchive={openArchive} onUnarchive={setTarget} />
          )}
        </CardContent>
      </Card>

      <details className="rounded-lg border border-border bg-card p-4">
        <summary className="min-h-11 cursor-pointer py-2 font-heading text-h4">รุ่นที่เก็บถาวร ({archived.length})</summary>
        <div className="pt-4">
          {archived.length === 0 ? <EmptyState icon={ArchiveIcon} title="ยังไม่มีรุ่นที่เก็บถาวร" /> : <CohortTable cohorts={archived} academicYear={academicYear} onRename={(cohort) => { setEditing(cohort); setRename(cohort.nickname ?? ""); }} onArchive={openArchive} onUnarchive={setTarget} />}
        </div>
      </details>

      <Dialog open={Boolean(editing)} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>เปลี่ยนชื่อรุ่น {editing?.cohortCode}</DialogTitle><DialogDescription>รหัสรุ่นจะไม่เปลี่ยน ชื่อเล่นนี้ใช้ต่อท้ายป้ายรุ่นในระบบ</DialogDescription></DialogHeader>
          <div className="flex flex-col gap-2"><Label htmlFor="rename-cohort">ชื่อเล่น</Label><Input id="rename-cohort" value={rename} onChange={(event) => setRename(event.target.value)} maxLength={80} /></div>
          {editing && <p className="rounded-md bg-muted p-3 text-body-sm" aria-live="polite">ตัวอย่างชื่อรุ่น: {previewLabel(editing.cohortCode, rename, academicYear)}</p>}
          <DialogFooter><Button className="w-full" disabled={loading} onClick={() => editing && saveJson(`/api/admin/system/cohorts/${editing.id}`, "PATCH", { nickname: rename.trim() || null })}>บันทึกชื่อรุ่น</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={archiveOpen} onOpenChange={setArchiveOpen}>
        <AlertDialogContent className="sm:max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle>ปิดใช้งานรุ่น {target?.cohortCode}?</AlertDialogTitle>
            <AlertDialogDescription>รอบเก็บเงินที่กำลังเปิดจะหยุดทำงาน สมาชิกยังดูประวัติและชำระรายการเดิมได้</AlertDialogDescription>
          </AlertDialogHeader>
          {loading ? <p className="text-body-sm text-subtle-foreground">กำลังตรวจสอบรอบเก็บเงิน…</p> : cycles.length > 0 ? (
            <div className="max-h-52 overflow-y-auto rounded-md border p-3"><p className="mb-2 text-body-sm font-medium">รอบต่อไปนี้จะหยุดทำงาน</p><ul className="flex flex-col gap-2 text-body-sm">{cycles.map((cycle) => <li key={cycle.cycleId} className="flex flex-col"><span>{cycle.name}</span><span className="text-caption text-subtle-foreground">กำหนดรอบถัดไป {formatDateTime(new Date(cycle.nextRunAt))}</span></li>)}</ul></div>
          ) : <p className="text-body-sm text-subtle-foreground">ไม่มีรอบเก็บเงินที่กำลังเปิดอยู่</p>}
          <AlertDialogFooter><AlertDialogCancel>ยกเลิก</AlertDialogCancel><AlertDialogAction disabled={loading || !target} variant="destructive" onClick={() => target && saveJson(`/api/admin/system/cohorts/${target.id}`, "POST", { action: "archive" })}>ปิดใช้งานรุ่น</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={Boolean(target && target.status === "archived" && !archiveOpen)} onOpenChange={(open) => !open && setTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>เปิดใช้งานรุ่น {target?.cohortCode}?</AlertDialogTitle><AlertDialogDescription>สมาชิกจะกลับมาใช้งานได้ตามปกติ รอบเก็บเงินที่เคยหยุดจะยังคงหยุดอยู่ ต้องเปิดแต่ละรอบด้วยตนเอง</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>ยกเลิก</AlertDialogCancel><AlertDialogAction disabled={loading || !target} onClick={() => target && saveJson(`/api/admin/system/cohorts/${target.id}`, "POST", { action: "unarchive" })}><RotateCcwIcon aria-hidden />เปิดใช้งานรุ่น</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function CohortTable({ cohorts, academicYear, onRename, onArchive, onUnarchive }: {
  cohorts: CohortAdminRow[];
  academicYear: number;
  onRename: (cohort: CohortAdminRow) => void;
  onArchive: (cohort: CohortAdminRow) => void;
  onUnarchive: (cohort: CohortAdminRow) => void;
}) {
  return <Table><TableHeader><TableRow><TableHead>รุ่น</TableHead><TableHead>สถานะ</TableHead><TableHead>สมาชิก</TableHead><TableHead>Group admin</TableHead><TableHead className="text-right">จัดการ</TableHead></TableRow></TableHeader><TableBody>
    {cohorts.map((cohort) => <TableRow key={cohort.id}>
      <TableCell><CohortBadge cohort={cohort} currentAcademicYear={academicYear} /></TableCell>
      <TableCell><CohortStateBadge status={cohort.status} /></TableCell><TableCell>{cohort.members.toLocaleString("th-TH")}</TableCell><TableCell>{cohort.groupAdmins.toLocaleString("th-TH")}</TableCell>
      <TableCell><div className="flex flex-wrap justify-end gap-2"><Button size="sm" variant="outline" onClick={() => onRename(cohort)}><PencilIcon aria-hidden />เปลี่ยนชื่อ</Button>{cohort.status === "active" ? <Button size="sm" variant="outline" className="text-destructive hover:text-destructive" onClick={() => onArchive(cohort)}><ArchiveIcon aria-hidden />ปิดใช้งาน</Button> : <Button size="sm" variant="outline" onClick={() => onUnarchive(cohort)}><RotateCcwIcon aria-hidden />เปิดใช้งาน</Button>}</div></TableCell>
    </TableRow>)}
  </TableBody></Table>;
}
