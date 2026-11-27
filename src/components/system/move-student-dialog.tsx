"use client";

import { systemMoveStudentDialogMessages as messages } from "@/i18n/messages/th/admin/system";


import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowRightIcon, ArrowRightLeftIcon, CheckCircle2Icon, CircleAlertIcon, XCircleIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { CohortMonogram } from "@/components/admin-ui/cohort-monogram";
import { StepRail } from "@/components/admin-ui/step-rail";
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

export function MoveStudentDialog({ studentRecordId, studentName, currentGroupId, cohorts, hideTrigger = false, open, onOpenChange, finalFocus }: {
  studentRecordId: string;
  studentName: string;
  currentGroupId: string;
  cohorts: CohortAdminRow[];
  hideTrigger?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  finalFocus?: () => HTMLElement | null;
}) {
  const router = useRouter();
  const targets = cohorts.filter((cohort) => cohort.status === "active" && cohort.id !== currentGroupId);
  const currentCohort = cohorts.find((cohort) => cohort.id === currentGroupId);
  const [internalOpen, setInternalOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [targetGroupId, setTargetGroupId] = useState(targets[0]?.id ?? "");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const confirmCancelRef = useRef<HTMLButtonElement>(null);
  const dialogOpen = open ?? internalOpen;
  const targetCohort = cohorts.find((cohort) => cohort.id === targetGroupId);

  function updateOpen(next: boolean) {
    setInternalOpen(next);
    onOpenChange?.(next);
    if (!next) setPreview(null);
  }

  async function inspect() {
    if (!targetGroupId) return;
    setBusy(true);
    setPreview(null);
    try {
      const response = await fetch(`/api/admin/system/students/${studentRecordId}/move?targetGroupId=${encodeURIComponent(targetGroupId)}`);
      const data = await response.json() as Preview & { error?: string };
      if (!response.ok) throw new Error(data.error ?? messages.error);
      setPreview(data);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : messages.error);
    } finally { setBusy(false); }
  }

  async function move() {
    setBusy(true);
    try {
      const response = await fetch(`/api/admin/system/students/${studentRecordId}/move`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ targetGroupId }),
      });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error ?? messages.error2);
      toast.success(messages.successToast);
      setConfirm(false);
      updateOpen(false);
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : messages.error2);
    } finally { setBusy(false); }
  }

  return <>
    <Dialog open={dialogOpen} onOpenChange={updateOpen}>
      {!hideTrigger && <DialogTrigger render={<Button size="sm" variant="outline" disabled={targets.length === 0} />}><ArrowRightLeftIcon aria-hidden />{messages.copy}</DialogTrigger>}
      <DialogContent className="sm:max-w-lg" finalFocus={finalFocus}>
        <DialogHeader><DialogTitle>{messages.copy2}{studentName}{messages.copy3}</DialogTitle><DialogDescription>{messages.copy4}</DialogDescription></DialogHeader>
        {currentCohort && targetCohort && <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-secondary/40 p-3"><div className="flex items-center gap-2"><CohortMonogram code={currentCohort.cohortCode} status={currentCohort.status} size="sm" /><span className="text-body-sm font-medium">{messages.cohort}{currentCohort.cohortCode}</span></div><ArrowRightIcon className="size-4 text-subtle-foreground" aria-hidden /><div className="flex items-center gap-2"><CohortMonogram code={targetCohort.cohortCode} status={targetCohort.status} size="sm" /><span className="text-body-sm font-medium">{messages.cohort}{targetCohort.cohortCode}</span></div></div>}
        <StepRail steps={[{ id: "target", label: messages.selectLabel }, { id: "inspect", label: messages.label }, { id: "confirm", label: messages.confirm }]} current={confirm ? "confirm" : preview ? "inspect" : "target"} completed={preview ? ["target"] : []} />
        {targets.length === 0 ? <Alert><CircleAlertIcon aria-hidden /><div><AlertTitle>{messages.empty}</AlertTitle><AlertDescription>{messages.create}</AlertDescription></div></Alert> : <>
          <div className="flex flex-col gap-2"><Label htmlFor={`move-cohort-${studentRecordId}`}>{messages.copy5}</Label><select id={`move-cohort-${studentRecordId}`} value={targetGroupId} onChange={(event) => { setTargetGroupId(event.target.value); setPreview(null); }} className="h-11 rounded-md border border-input bg-card px-3 text-base outline-none focus-visible:ring-3 focus-visible:ring-ring md:text-body-sm">{targets.map((cohort) => <option key={cohort.id} value={cohort.id}>{messages.cohort}{cohort.cohortCode}{cohort.nickname ? ` · ${cohort.nickname}` : ""}</option>)}</select></div>
          {preview && <div className="flex flex-col gap-4 rounded-md border border-border p-4">
            <div className="flex items-start justify-between gap-3"><div className="flex items-start gap-2"><span className={preview.blockers.balanceSatang === 0 ? "mt-0.5 text-success-foreground" : "mt-0.5 text-destructive"}>{preview.blockers.balanceSatang === 0 ? <CheckCircle2Icon aria-hidden className="size-4" /> : <XCircleIcon aria-hidden className="size-4" />}</span><span className="text-body-sm font-medium">{messages.copy6}</span></div><MoneyAmount satang={preview.blockers.balanceSatang} /></div>
            <div className="border-t border-border pt-3">
              <div className="flex items-start gap-2"><span className={preview.blockers.openPayments.length === 0 ? "mt-0.5 text-success-foreground" : "mt-0.5 text-destructive"}>{preview.blockers.openPayments.length === 0 ? <CheckCircle2Icon aria-hidden className="size-4" /> : <XCircleIcon aria-hidden className="size-4" />}</span><span className="text-body-sm font-medium">{messages.empty2}</span></div>
              {preview.blockers.openPayments.length > 0 && <ul className="mt-2 flex flex-col gap-3 pl-6">{preview.blockers.openPayments.map((payment) => <li key={payment.paymentId} className="flex flex-col gap-1 border-t border-border pt-3"><Link href={payment.href} className="min-h-11 content-center text-body-sm text-accent underline underline-offset-2">{payment.collectionTitle} <span className="font-mono text-caption">({payment.paymentId.slice(-8)})</span></Link><PaymentStatusBadge status={payment.status} dueDate={new Date(payment.dueDate)} /></li>)}</ul>}
              {preview.blockers.openPayments.length === 0 && <p className="mt-1 pl-6 text-caption text-success-foreground">{messages.empty3}</p>}
            </div>
            <p className={preview.allowed ? "text-body-sm text-success-foreground" : "text-body-sm text-destructive"}>{preview.allowed ? messages.text : messages.text2}</p>
          </div>}
          <DialogFooter className="sm:flex-row"><Button variant="outline" onClick={inspect} disabled={busy || !targetGroupId}>{messages.label}</Button><Button disabled={busy || !preview?.allowed} onClick={() => setConfirm(true)}>{messages.confirm2}</Button></DialogFooter>
        </>}
      </DialogContent>
    </Dialog>
    <AlertDialog open={confirm} onOpenChange={setConfirm}><AlertDialogContent initialFocus={confirmCancelRef}><AlertDialogHeader><AlertDialogTitle>{messages.confirm3}{studentName}?</AlertDialogTitle><AlertDialogDescription>{messages.copy7}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel ref={confirmCancelRef}>{messages.copy8}</AlertDialogCancel><AlertDialogAction disabled={busy || !preview?.allowed} onClick={move}>{messages.confirm4}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </>;
}
