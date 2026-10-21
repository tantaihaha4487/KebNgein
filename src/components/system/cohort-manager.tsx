"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArchiveIcon, ChevronDownIcon, LoaderCircleIcon, PauseCircleIcon, PencilIcon, PlusIcon, RotateCcwIcon } from "lucide-react";
import { CohortMonogram } from "@/components/admin-ui/cohort-monogram";
import { CohortName } from "@/components/admin-ui/cohort-name";
import { DataPanel } from "@/components/admin-ui/data-panel";
import { RowCard, RowCardList } from "@/components/admin-ui/responsive-rows";
import { CohortStateBadge } from "@/components/system/cohort-state-badge";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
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
  const archiveCancelRef = useRef<HTMLButtonElement>(null);
  const unarchiveCancelRef = useRef<HTMLButtonElement>(null);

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

  function openRename(cohort: CohortAdminRow) {
    setEditing(cohort);
    setRename(cohort.nickname ?? "");
  }

  const createAction = (
    <Dialog open={createOpen} onOpenChange={setCreateOpen}>
      <DialogTrigger render={<Button />}><PlusIcon aria-hidden />สร้างรุ่น</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>สร้างรุ่น</DialogTitle><DialogDescription>กำหนดรหัสตามสองหลักหน้าของรหัสนักศึกษา แล้วใส่ชื่อเล่นได้ตามต้องการ</DialogDescription></DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2"><Label htmlFor="cohort-code">รหัสรุ่น</Label><Input id="cohort-code" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 2))} inputMode="numeric" maxLength={2} placeholder="เช่น 68" /></div>
          <div className="flex flex-col gap-2"><Label htmlFor="cohort-nickname">ชื่อเล่น (ไม่บังคับ)</Label><Input id="cohort-nickname" value={nickname} onChange={(event) => setNickname(event.target.value)} placeholder="เช่น รุ่นพี่ใหญ่" /></div>
          <div className="flex items-center gap-3 rounded-md border border-border bg-secondary/50 p-3" aria-live="polite"><CohortMonogram code={/^\d{2}$/.test(code) ? code : "··"} size="lg" /><div className="min-w-0"><p className="text-caption text-subtle-foreground">ตัวอย่างป้ายรุ่น</p><p className="text-body-sm font-medium">{liveLabel}</p></div></div>
        </div>
        <DialogFooter><Button className="w-full" disabled={!/^\d{2}$/.test(code) || loading} onClick={() => saveJson("/api/admin/system/cohorts", "POST", { cohortCode: code, nickname })}>สร้างรุ่น</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );

  return (
    <div className="flex flex-col gap-6">
      <DataPanel title="รุ่นที่เปิดใช้งาน" count={active.length} actions={createAction}>
        {active.length === 0 ? <div className="px-4 pb-5 sm:px-6"><EmptyState icon={PlusIcon} title="ยังไม่มีรุ่นที่เปิดใช้งาน" description="สร้างรุ่นก่อนเริ่มจัดการรายชื่อนักศึกษาและรายการเก็บเงิน" /></div> : <CohortRows cohorts={active} academicYear={academicYear} onRename={openRename} onArchive={openArchive} onUnarchive={setTarget} />}
      </DataPanel>

      <details className="group overflow-hidden rounded-md border border-border bg-card">
        <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 px-4 py-3 font-heading text-h3 sm:px-6 [&::-webkit-details-marker]:hidden"><span>รุ่นที่เก็บถาวร <span className="font-money text-body-sm text-subtle-foreground">({archived.length.toLocaleString("th-TH")})</span></span><ChevronDownIcon className="size-4 text-subtle-foreground group-open:rotate-180" aria-hidden /></summary>
        <div className="border-t border-border">
          {archived.length === 0 ? <div className="px-4 py-4 sm:px-6"><EmptyState icon={ArchiveIcon} title="ยังไม่มีรุ่นที่เก็บถาวร" /></div> : <CohortRows cohorts={archived} academicYear={academicYear} onRename={openRename} onArchive={openArchive} onUnarchive={setTarget} />}
        </div>
      </details>

      <Dialog open={Boolean(editing)} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>เปลี่ยนชื่อรุ่น {editing?.cohortCode}</DialogTitle><DialogDescription>รหัสรุ่นจะไม่เปลี่ยน ชื่อเล่นนี้ใช้ต่อท้ายป้ายรุ่นในระบบ</DialogDescription></DialogHeader>
          <div className="flex flex-col gap-2"><Label htmlFor="rename-cohort">ชื่อเล่น</Label><Input id="rename-cohort" value={rename} onChange={(event) => setRename(event.target.value)} maxLength={80} /></div>
          {editing && <div className="flex items-center gap-3 rounded-md border border-border bg-secondary/50 p-3" aria-live="polite"><CohortMonogram code={editing.cohortCode} status={editing.status} size="lg" /><div className="min-w-0"><p className="text-caption text-subtle-foreground">ตัวอย่างป้ายรุ่น</p><p className="text-body-sm font-medium">{previewLabel(editing.cohortCode, rename, academicYear)}</p></div></div>}
          <DialogFooter><Button className="w-full" disabled={loading} onClick={() => editing && saveJson(`/api/admin/system/cohorts/${editing.id}`, "PATCH", { nickname: rename.trim() || null })}>บันทึกชื่อรุ่น</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={archiveOpen} onOpenChange={setArchiveOpen}>
        <AlertDialogContent className="sm:max-w-lg" initialFocus={archiveCancelRef}>
          <AlertDialogHeader><AlertDialogTitle>ปิดใช้งานรุ่น {target?.cohortCode}?</AlertDialogTitle><AlertDialogDescription>รอบเก็บเงินที่กำลังเปิดจะหยุดทำงาน สมาชิกยังดูประวัติและชำระรายการเดิมได้</AlertDialogDescription></AlertDialogHeader>
          {loading ? <p className="flex items-center gap-2 text-body-sm text-subtle-foreground"><LoaderCircleIcon className="size-4 animate-spin" aria-hidden />กำลังตรวจสอบรอบเก็บเงิน…</p> : cycles.length > 0 ? (
            <div className="max-h-52 overflow-y-auto rounded-md border border-border p-3"><p className="mb-2 text-body-sm font-medium">รอบต่อไปนี้จะหยุดทำงาน</p><ul className="flex flex-col gap-3">{cycles.map((cycle) => <li key={cycle.cycleId} className="flex items-start gap-3 border-t border-border pt-3"><PauseCircleIcon className="mt-0.5 size-4 shrink-0 text-warning-foreground" aria-hidden /><div className="min-w-0"><p className="text-body-sm font-medium">{cycle.name}</p><p className="text-caption text-subtle-foreground">กำหนดรอบถัดไป {formatDateTime(new Date(cycle.nextRunAt))}</p></div></li>)}</ul></div>
          ) : <p className="text-body-sm text-subtle-foreground">ไม่มีรอบเก็บเงินที่กำลังเปิดอยู่</p>}
          <AlertDialogFooter><AlertDialogCancel ref={archiveCancelRef}>ยกเลิก</AlertDialogCancel><AlertDialogAction disabled={loading || !target} variant="destructive" onClick={() => target && saveJson(`/api/admin/system/cohorts/${target.id}`, "POST", { action: "archive" })}>ปิดใช้งานรุ่น</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={Boolean(target && target.status === "archived" && !archiveOpen)} onOpenChange={(open) => !open && setTarget(null)}>
        <AlertDialogContent initialFocus={unarchiveCancelRef}><AlertDialogHeader><AlertDialogTitle>เปิดใช้งานรุ่น {target?.cohortCode}?</AlertDialogTitle><AlertDialogDescription>สมาชิกจะกลับมาใช้งานได้ตามปกติ รอบเก็บเงินที่เคยหยุดจะยังคงหยุดอยู่ ต้องเปิดแต่ละรอบด้วยตนเอง</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel ref={unarchiveCancelRef}>ยกเลิก</AlertDialogCancel><AlertDialogAction disabled={loading || !target} onClick={() => target && saveJson(`/api/admin/system/cohorts/${target.id}`, "POST", { action: "unarchive" })}><RotateCcwIcon aria-hidden />เปิดใช้งานรุ่น</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function CohortRows({ cohorts, academicYear, onRename, onArchive, onUnarchive }: {
  cohorts: CohortAdminRow[];
  academicYear: number;
  onRename: (cohort: CohortAdminRow) => void;
  onArchive: (cohort: CohortAdminRow) => void;
  onUnarchive: (cohort: CohortAdminRow) => void;
}) {
  return <>
    <div className="hidden @4xl/page:block">
      <Table><TableHeader><TableRow><TableHead>รุ่น</TableHead><TableHead>สถานะ</TableHead><TableHead className="text-right">สมาชิก</TableHead><TableHead>Group admin</TableHead><TableHead className="text-right">จัดการ</TableHead></TableRow></TableHeader><TableBody>
        {cohorts.map((cohort) => <TableRow key={cohort.id}>
          <TableCell><CohortName cohort={cohort} currentAcademicYear={academicYear} size="md" /></TableCell>
          <TableCell><CohortStateBadge status={cohort.status} /></TableCell>
          <TableCell className="text-right font-money tabular-nums">{cohort.members.toLocaleString("th-TH")}</TableCell>
          <TableCell>{cohort.groupAdmins === 0 ? <span className="text-caption text-subtle-foreground">Super admin ดูแลแทน</span> : <span className="font-money tabular-nums">{cohort.groupAdmins.toLocaleString("th-TH")}</span>}</TableCell>
          <TableCell><CohortActions cohort={cohort} onRename={onRename} onArchive={onArchive} onUnarchive={onUnarchive} compact={false} /></TableCell>
        </TableRow>)}
      </TableBody></Table>
    </div>
    <div className="@4xl/page:hidden"><RowCardList>{cohorts.map((cohort) => <RowCard key={cohort.id} title={<CohortName cohort={cohort} currentAcademicYear={academicYear} />} subtitle={<span>{cohort.members.toLocaleString("th-TH")} สมาชิก · {cohort.groupAdmins === 0 ? "Super admin ดูแลแทน" : `${cohort.groupAdmins.toLocaleString("th-TH")} Group admin`}</span>} status={<CohortStateBadge status={cohort.status} />}><CohortActions cohort={cohort} onRename={onRename} onArchive={onArchive} onUnarchive={onUnarchive} compact /></RowCard>)}</RowCardList></div>
  </>;
}

function CohortActions({ cohort, onRename, onArchive, onUnarchive, compact }: {
  cohort: CohortAdminRow;
  onRename: (cohort: CohortAdminRow) => void;
  onArchive: (cohort: CohortAdminRow) => void;
  onUnarchive: (cohort: CohortAdminRow) => void;
  compact: boolean;
}) {
  return <div className={compact ? "grid grid-cols-2 gap-2 [&_[data-slot=button]]:w-full" : "flex flex-wrap justify-end gap-2"}><Button size="sm" variant="outline" onClick={() => onRename(cohort)}><PencilIcon aria-hidden />เปลี่ยนชื่อ</Button>{cohort.status === "active" ? <Button size="sm" variant="outline" className="text-destructive hover:text-destructive" onClick={() => onArchive(cohort)}><ArchiveIcon aria-hidden />ปิดใช้งาน</Button> : <Button size="sm" variant="outline" onClick={() => onUnarchive(cohort)}><RotateCcwIcon aria-hidden />เปิดใช้งาน</Button>}</div>;
}
