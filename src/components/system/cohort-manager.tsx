"use client";

import { systemCohortManagerMessages as messages } from "@/i18n/messages/th/admin/system";
import { formatMessage } from "@/i18n/format-message";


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
  if (!/^\d{2}$/.test(code)) return messages.text;
  const yearLevel = academicYear - (2500 + Number(code)) + 1;
  const year = yearLevel <= 0 ? messages.year : yearLevel >= 5 ? messages.year2 : formatMessage(messages.year3, { yearLevel: `${yearLevel}` });
  return formatMessage(messages.text2, { code: `${code}`, year: `${year}`, value3: `${nickname.trim() ? ` · ${nickname.trim()}` : ""}` });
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
      if (!response.ok) throw new Error(data.error ?? messages.saveError);
      toast.success(messages.successToast);
      setCreateOpen(false);
      setEditing(null);
      setArchiveOpen(false);
      setTarget(null);
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : messages.saveError);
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
      if (!response.ok) throw new Error(data.error ?? messages.error);
      setCycles(data.activeCycles ?? []);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : messages.error);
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
      <DialogTrigger render={<Button />}><PlusIcon aria-hidden />{messages.createAction}</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>{messages.createAction}</DialogTitle><DialogDescription>{messages.createAction2}</DialogDescription></DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2"><Label htmlFor="cohort-code">{messages.createAction3}</Label><Input id="cohort-code" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 2))} inputMode="numeric" maxLength={2} placeholder={messages.placeholder} /></div>
          <div className="flex flex-col gap-2"><Label htmlFor="cohort-nickname">{messages.createAction4}</Label><Input id="cohort-nickname" value={nickname} onChange={(event) => setNickname(event.target.value)} placeholder={messages.placeholder2} /></div>
          <div className="flex items-center gap-3 rounded-md border border-border bg-secondary/50 p-3" aria-live="polite"><CohortMonogram code={/^\d{2}$/.test(code) ? code : "··"} size="lg" /><div className="min-w-0"><p className="text-caption text-subtle-foreground">{messages.createAction5}</p><p className="text-body-sm font-medium">{liveLabel}</p></div></div>
        </div>
        <DialogFooter><Button className="w-full" disabled={!/^\d{2}$/.test(code) || loading} onClick={() => saveJson("/api/admin/system/cohorts", "POST", { cohortCode: code, nickname })}>{messages.createAction}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );

  return (
    <div className="flex flex-col gap-6">
      <DataPanel title={messages.title} count={active.length} actions={createAction}>
        {active.length === 0 ? <div className="px-4 pb-5 sm:px-6"><EmptyState icon={PlusIcon} title={messages.title2} /></div> : <CohortRows cohorts={active} academicYear={academicYear} onRename={openRename} onArchive={openArchive} onUnarchive={setTarget} />}
      </DataPanel>

      <details className="group overflow-hidden rounded-md border border-border bg-card">
        <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 px-4 py-3 font-heading text-h3 sm:px-6 [&::-webkit-details-marker]:hidden"><span>{messages.copy}<span className="font-money text-body-sm text-subtle-foreground">({archived.length.toLocaleString("th-TH")})</span></span><ChevronDownIcon className="size-4 text-subtle-foreground group-open:rotate-180" aria-hidden /></summary>
        <div className="border-t border-border">
          {archived.length === 0 ? <div className="px-4 py-4 sm:px-6"><EmptyState icon={ArchiveIcon} title={messages.title3} /></div> : <CohortRows cohorts={archived} academicYear={academicYear} onRename={openRename} onArchive={openArchive} onUnarchive={setTarget} />}
        </div>
      </details>

      <Dialog open={Boolean(editing)} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>{messages.copy2}{editing?.cohortCode}</DialogTitle><DialogDescription>{messages.copy3}</DialogDescription></DialogHeader>
          <div className="flex flex-col gap-2"><Label htmlFor="rename-cohort">{messages.nickname}</Label><Input id="rename-cohort" value={rename} onChange={(event) => setRename(event.target.value)} maxLength={80} /></div>
          {editing && <div className="flex items-center gap-3 rounded-md border border-border bg-secondary/50 p-3" aria-live="polite"><CohortMonogram code={editing.cohortCode} status={editing.status} size="lg" /><div className="min-w-0"><p className="text-caption text-subtle-foreground">{messages.createAction5}</p><p className="text-body-sm font-medium">{previewLabel(editing.cohortCode, rename, academicYear)}</p></div></div>}
          <DialogFooter><Button className="w-full" disabled={loading} onClick={() => editing && saveJson(`/api/admin/system/cohorts/${editing.id}`, "PATCH", { nickname: rename.trim() || null })}>{messages.save}</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={archiveOpen} onOpenChange={setArchiveOpen}>
        <AlertDialogContent className="sm:max-w-lg" initialFocus={archiveCancelRef}>
          <AlertDialogHeader><AlertDialogTitle>{messages.close}{target?.cohortCode}?</AlertDialogTitle><AlertDialogDescription>{messages.pending}</AlertDialogDescription></AlertDialogHeader>
          {loading ? <p className="flex items-center gap-2 text-body-sm text-subtle-foreground"><LoaderCircleIcon className="size-4 animate-spin" aria-hidden />{messages.loading}</p> : cycles.length > 0 ? (
            <div className="max-h-52 overflow-y-auto rounded-md border border-border p-3"><p className="mb-2 text-body-sm font-medium">{messages.pending2}</p><ul className="flex flex-col gap-3">{cycles.map((cycle) => <li key={cycle.cycleId} className="flex items-start gap-3 border-t border-border pt-3"><PauseCircleIcon className="mt-0.5 size-4 shrink-0 text-warning-foreground" aria-hidden /><div className="min-w-0"><p className="text-body-sm font-medium">{cycle.name}</p><p className="text-caption text-subtle-foreground">{messages.copy4}{formatDateTime(new Date(cycle.nextRunAt))}</p></div></li>)}</ul></div>
          ) : <p className="text-body-sm text-subtle-foreground">{messages.empty}</p>}
          <AlertDialogFooter><AlertDialogCancel ref={archiveCancelRef}>{messages.cancel}</AlertDialogCancel><AlertDialogAction disabled={loading || !target} variant="destructive" onClick={() => target && saveJson(`/api/admin/system/cohorts/${target.id}`, "POST", { action: "archive" })}>{messages.close2}</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={Boolean(target && target.status === "archived" && !archiveOpen)} onOpenChange={(open) => !open && setTarget(null)}>
        <AlertDialogContent initialFocus={unarchiveCancelRef}><AlertDialogHeader><AlertDialogTitle>{messages.copy5}{target?.cohortCode}?</AlertDialogTitle><AlertDialogDescription>{messages.copy6}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel ref={unarchiveCancelRef}>{messages.cancel}</AlertDialogCancel><AlertDialogAction disabled={loading || !target} onClick={() => target && saveJson(`/api/admin/system/cohorts/${target.id}`, "POST", { action: "unarchive" })}><RotateCcwIcon aria-hidden />{messages.copy7}</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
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
      <Table><TableHeader><TableRow><TableHead>{messages.cohort}</TableHead><TableHead>{messages.status}</TableHead><TableHead className="text-right">{messages.members}</TableHead><TableHead>{messages.copy8}</TableHead><TableHead className="text-right">{messages.copy9}</TableHead></TableRow></TableHeader><TableBody>
        {cohorts.map((cohort) => <TableRow key={cohort.id}>
          <TableCell><CohortName cohort={cohort} currentAcademicYear={academicYear} size="md" /></TableCell>
          <TableCell><CohortStateBadge status={cohort.status} /></TableCell>
          <TableCell className="text-right font-money tabular-nums">{cohort.members.toLocaleString("th-TH")}</TableCell>
          <TableCell>{cohort.groupAdmins === 0 ? <span className="text-caption text-subtle-foreground">{messages.copy10}</span> : <span className="font-money tabular-nums">{cohort.groupAdmins.toLocaleString("th-TH")}</span>}</TableCell>
          <TableCell><CohortActions cohort={cohort} onRename={onRename} onArchive={onArchive} onUnarchive={onUnarchive} compact={false} /></TableCell>
        </TableRow>)}
      </TableBody></Table>
    </div>
    <div className="@4xl/page:hidden"><RowCardList>{cohorts.map((cohort) => <RowCard key={cohort.id} title={<CohortName cohort={cohort} currentAcademicYear={academicYear} />} subtitle={<span>{cohort.members.toLocaleString("th-TH")}{messages.subtitle}{cohort.groupAdmins === 0 ? messages.copy10 : formatMessage(messages.subtitle2, { groupAdmins: `${cohort.groupAdmins.toLocaleString("th-TH")}` })}</span>} status={<CohortStateBadge status={cohort.status} />}><CohortActions cohort={cohort} onRename={onRename} onArchive={onArchive} onUnarchive={onUnarchive} compact /></RowCard>)}</RowCardList></div>
  </>;
}

function CohortActions({ cohort, onRename, onArchive, onUnarchive, compact }: {
  cohort: CohortAdminRow;
  onRename: (cohort: CohortAdminRow) => void;
  onArchive: (cohort: CohortAdminRow) => void;
  onUnarchive: (cohort: CohortAdminRow) => void;
  compact: boolean;
}) {
  return <div className={compact ? "grid grid-cols-2 gap-2 [&_[data-slot=button]]:w-full" : "flex flex-wrap justify-end gap-2"}><Button size="sm" variant="outline" onClick={() => onRename(cohort)}><PencilIcon aria-hidden />{messages.copy11}</Button>{cohort.status === "active" ? <Button size="sm" variant="outline" className="text-destructive hover:text-destructive" onClick={() => onArchive(cohort)}><ArchiveIcon aria-hidden />{messages.close3}</Button> : <Button size="sm" variant="outline" onClick={() => onUnarchive(cohort)}><RotateCcwIcon aria-hidden />{messages.copy12}</Button>}</div>;
}
