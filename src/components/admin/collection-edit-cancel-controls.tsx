"use client";

import { adminCollectionEditCancelControlsMessages as messages } from "@/i18n/messages/th/admin/admin";


import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DateInput } from "@/components/ui/date-input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { MoneyAmount } from "@/components/ui/money-amount";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ManualResendButton } from "@/components/admin/manual-resend-button";
import { StepRail } from "@/components/admin-ui/step-rail";
import { PencilLineIcon, TriangleAlertIcon, XCircleIcon } from "lucide-react";

type EditFields = { title: string; reason: string; amountBaht: string; dueDate: string };
type EditPreview = { previewHash: string; affectedPaymentCount: number };
type AffectedMember = {
  paymentId: string;
  name: string;
  studentId: string;
  originalAmountSatang: number;
  netAmountDueSatang: number;
};
type CancelPreview = {
  previewHash: string;
  members: Array<{
    paymentId: string;
    name: string;
    studentId: string;
    status: string;
    creditToReturnSatang: number;
    debtToRestoreSatang: number;
  }>;
  totals: {
    reversalEligiblePaymentCount: number;
    creditToReturnSatang: number;
    debtToRestoreSatang: number;
    cashPaidPaymentCount: number;
  };
};

function dateInputValue(value: string): string {
  return new Date(value).toISOString().slice(0, 10);
}

function statusLabel(status: string): string {
  return ({
    unpaid: messages.unpaid,
    rejected: messages.rejected,
    pending_review: messages.pendingReview,
    paid_by_credit: messages.paidByCredit,
  } as Record<string, string>)[status] ?? status;
}

export function CollectionEditCancelControls({
  cohortCode,
  collectionId,
  title: initialTitle,
  reason: initialReason,
  dueDate: initialDueDate,
  amountPerMemberSatang,
  urgent,
  editRecoveryPending = false,
}: {
  cohortCode: string;
  collectionId: string;
  title: string;
  reason: string | null;
  dueDate: string;
  amountPerMemberSatang: number;
  urgent: boolean;
  editRecoveryPending?: boolean;
}) {
  const router = useRouter();
  const cancelReasonRef = useRef<HTMLTextAreaElement>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [editStep, setEditStep] = useState<"fields" | "confirm">("fields");
  const [fields, setFields] = useState<EditFields>(() => ({
    title: initialTitle,
    reason: initialReason ?? "",
    amountBaht: (amountPerMemberSatang / 100).toFixed(2),
    dueDate: dateInputValue(initialDueDate),
  }));
  const [editPreview, setEditPreview] = useState<EditPreview | null>(null);
  const [loadingEditPreview, setLoadingEditPreview] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [affectedMembers, setAffectedMembers] = useState<AffectedMember[]>([]);

  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelPreview, setCancelPreview] = useState<CancelPreview | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [loadingCancelPreview, setLoadingCancelPreview] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  function setField(key: keyof EditFields, value: string) {
    setFields((current) => ({ ...current, [key]: value }));
  }

  async function loadEditPreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoadingEditPreview(true);
    try {
      const response = await fetch(`/api/admin/${cohortCode}/collections/${collectionId}/edit/preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(fields),
      });
      const data = await response.json() as EditPreview & { error?: string };
      if (!response.ok) {
        toast.error(data.error ?? messages.errorToast);
        return;
      }
      setEditPreview(data);
      setEditStep("confirm");
    } catch {
      toast.error(messages.errorToast2);
    } finally {
      setLoadingEditPreview(false);
    }
  }

  async function saveEdit() {
    if (!editPreview) return;
    setSavingEdit(true);
    try {
      const response = await fetch(`/api/admin/${cohortCode}/collections/${collectionId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...fields, previewHash: editPreview.previewHash }),
      });
      const data = await response.json() as { error?: string; affectedMembers?: AffectedMember[] };
      if (!response.ok) {
        toast.error(data.error ?? messages.errorToast3);
        setEditPreview(null);
        setEditStep("fields");
        return;
      }
      setAffectedMembers(data.affectedMembers ?? []);
      setEditOpen(false);
      toast.success(messages.successToast);
      router.refresh();
    } catch {
      toast.error(messages.errorToast2);
    } finally {
      setSavingEdit(false);
    }
  }

  async function loadCancelPreview() {
    setLoadingCancelPreview(true);
    try {
      const response = await fetch(`/api/admin/${cohortCode}/collections/${collectionId}/cancel/preview`);
      const data = await response.json() as CancelPreview & { error?: string };
      if (!response.ok) {
        setCancelPreview(null);
        toast.error(data.error ?? messages.errorToast4);
        return;
      }
      setCancelPreview(data);
    } catch {
      setCancelPreview(null);
      toast.error(messages.errorToast2);
    } finally {
      setLoadingCancelPreview(false);
    }
  }

  async function confirmCancel() {
    if (!cancelPreview || !cancelReason.trim()) return;
    setCancelling(true);
    try {
      const response = await fetch(`/api/admin/${cohortCode}/collections/${collectionId}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: cancelReason, previewHash: cancelPreview.previewHash }),
      });
      const data = await response.json() as { error?: string };
      if (!response.ok) {
        toast.error(data.error ?? messages.errorToast5);
        if (response.status === 409) await loadCancelPreview();
        return;
      }
      setCancelOpen(false);
      toast.success(messages.successToast2);
      router.refresh();
    } catch {
      toast.error(messages.errorToast6);
    } finally {
      setCancelling(false);
    }
  }

  return (
    <div className="flex flex-wrap items-start gap-4">
      {editRecoveryPending && (
        <div role="status" className="flex basis-full items-start gap-2 rounded-md border border-warning/40 bg-warning/[0.08] px-3 py-2.5 text-body-sm">
          <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-warning-foreground" aria-hidden />
          <p>{messages.copy}</p>
        </div>
      )}
      <AlertDialog open={editOpen} onOpenChange={(open) => {
        setEditOpen(open);
        if (open) {
          setFields({ title: initialTitle, reason: initialReason ?? "", amountBaht: (amountPerMemberSatang / 100).toFixed(2), dueDate: dateInputValue(initialDueDate) });
          setEditStep("fields");
          setEditPreview(null);
        }
      }}>
        <AlertDialogTrigger render={<Button variant="outline" className="min-h-11" />}>
          <PencilLineIcon aria-hidden />{messages.copy2}</AlertDialogTrigger>
        <AlertDialogContent className="gap-5 sm:max-w-xl">
          <AlertDialogHeader>
            <AlertDialogTitle>{editStep === "fields" ? messages.text : messages.confirm}</AlertDialogTitle>
            <AlertDialogDescription>
              {editStep === "fields" ? messages.text2 : messages.text3}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <StepRail
            steps={[
              { id: "fields", label: messages.label },
              { id: "confirm", label: messages.label2 },
            ]}
            current={editStep}
            completed={editStep === "confirm" ? ["fields"] : []}
          />
          {editStep === "fields" ? (
            <form onSubmit={(event) => void loadEditPreview(event)} className="flex flex-col gap-3">
              <div className="flex flex-col gap-2">
                <Label htmlFor="collection-edit-title">{messages.copy3}</Label>
                <Input id="collection-edit-title" value={fields.title} maxLength={200} onChange={(event) => setField("title", event.target.value)} required />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="collection-edit-reason">{messages.reason}{urgent ? messages.text4 : messages.text5}</Label>
                <Textarea id="collection-edit-reason" value={fields.reason} maxLength={1000} onChange={(event) => setField("reason", event.target.value)} required={urgent} rows={3} />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-2">
                  <Label htmlFor="collection-edit-amount">{messages.copy4}</Label>
                  <Input id="collection-edit-amount" type="number" min="0.01" step="0.01" value={fields.amountBaht} onChange={(event) => setField("amountBaht", event.target.value)} required />
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="collection-edit-due">{messages.copy5}</Label>
                  <DateInput id="collection-edit-due" value={fields.dueDate} onChange={(event) => setField("dueDate", event.target.value)} required />
                </div>
              </div>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={loadingEditPreview}>{messages.close}</AlertDialogCancel>
                <Button type="submit" disabled={loadingEditPreview}>{loadingEditPreview ? messages.loading : messages.text6}</Button>
              </AlertDialogFooter>
            </form>
          ) : (
            <>
              <div className="max-h-[45vh] overflow-y-auto rounded-md border border-border p-3 text-body-sm">
                <p>{messages.copy6}{editPreview?.affectedPaymentCount.toLocaleString("th-TH")}{messages.entry}</p>
                <p className="mt-2 text-subtle-foreground">{messages.copy7}</p>
                <p className="mt-2 font-medium">{messages.empty}</p>
              </div>
              <AlertDialogFooter>
                <Button variant="outline" onClick={() => { setEditStep("fields"); setEditPreview(null); }}>{messages.copy8}</Button>
                <Button onClick={() => void saveEdit()} disabled={savingEdit}>{savingEdit ? messages.loading2 : messages.confirm2}</Button>
              </AlertDialogFooter>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>

      <section aria-labelledby="collection-danger-zone-title" className="basis-full border-t border-border pt-4">
        <h2 id="collection-danger-zone-title" className="font-heading text-body-sm font-medium text-foreground">{messages.copy9}</h2>
        <p className="mt-1 text-caption text-subtle-foreground">{messages.cancel}</p>
        <div className="mt-3 w-fit rounded-md border border-destructive/20 bg-destructive/[0.04] p-3">
      <AlertDialog open={cancelOpen} onOpenChange={(open) => {
        setCancelOpen(open);
        if (open) {
          setCancelPreview(null);
          setCancelReason("");
          void loadCancelPreview();
        }
      }}>
        <AlertDialogTrigger render={<Button
          variant="outline"
          className="min-h-11 border-destructive/40 text-destructive hover:border-destructive hover:bg-destructive/10 hover:text-destructive"
        />}>
          <XCircleIcon aria-hidden />{messages.cancel2}</AlertDialogTrigger>
        <AlertDialogContent className="gap-5 sm:max-w-2xl" initialFocus={cancelReasonRef}>
          <AlertDialogHeader>
            <AlertDialogTitle>{messages.cancel3}</AlertDialogTitle>
            <AlertDialogDescription>{messages.copy10}</AlertDialogDescription>
          </AlertDialogHeader>
          <StepRail
            steps={[
              { id: "preview", label: messages.label3 },
              { id: "confirm", label: messages.confirmLabel },
            ]}
            current={cancelPreview ? "confirm" : "preview"}
            completed={cancelPreview ? ["preview"] : []}
          />
          <div className="flex max-h-[48vh] flex-col gap-3 overflow-y-auto text-body-sm">
            {loadingCancelPreview && <p role="status" className="text-subtle-foreground">{messages.loading3}</p>}
            {cancelPreview && (() => {
              // Only members who actually get something back are listed; the rest are counted.
              const refundRows = cancelPreview.members.filter((member) => member.creditToReturnSatang > 0 || member.debtToRestoreSatang > 0);
              const nothingToReturn = cancelPreview.members.length - refundRows.length;
              return (
              <>
                {refundRows.length > 0 ? <>
                <p className="font-medium">{messages.copy11}{refundRows.length.toLocaleString("th-TH")}{messages.copy12}</p>
                <div className="overflow-x-auto rounded-md border border-border">
                  <table className="w-full min-w-[560px] text-left text-body-sm">
                    <thead className="bg-secondary/60"><tr><th className="px-3 py-2">{messages.members}</th><th className="px-3 py-2">{messages.status}</th><th className="px-3 py-2">{messages.copy13}</th><th className="px-3 py-2">{messages.copy14}</th></tr></thead>
                    <tbody>
                      {refundRows.map((member) => (
                        <tr key={member.paymentId} className="border-t border-border">
                          <td className="px-3 py-2"><span className="block font-medium">{member.name}</span><span className="text-caption text-subtle-foreground">{member.studentId}</span></td>
                          <td className="px-3 py-2">{statusLabel(member.status)}</td>
                          <td className="px-3 py-2"><MoneyAmount satang={member.creditToReturnSatang} /></td>
                          <td className="px-3 py-2"><MoneyAmount satang={member.debtToRestoreSatang} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                </> : <p className="font-medium">{messages.empty2}</p>}
                {nothingToReturn > 0 && <p className="text-subtle-foreground">{refundRows.length > 0 ? messages.text7 : messages.members2}{nothingToReturn.toLocaleString("th-TH")}{messages.copy15}</p>}
                <div className="grid grid-cols-2 gap-x-3 gap-y-2 rounded-md border border-border bg-muted/30 p-3">
                  <span className="text-subtle-foreground">{messages.copy16}</span><MoneyAmount satang={cancelPreview.totals.creditToReturnSatang} className="text-right font-medium" />
                  <span className="text-subtle-foreground">{messages.copy17}</span><MoneyAmount satang={cancelPreview.totals.debtToRestoreSatang} className="text-right font-medium" />
                  <span className="col-span-2 text-caption text-subtle-foreground">{messages.copy18}{cancelPreview.totals.cashPaidPaymentCount.toLocaleString("th-TH")}{messages.copy19}</span>
                </div>
              </>
              );
            })()}
            <div className="flex flex-col gap-2">
              <Label htmlFor="collection-cancel-reason">{messages.copy20}</Label>
              <Textarea ref={cancelReasonRef} id="collection-cancel-reason" value={cancelReason} maxLength={1000} onChange={(event) => setCancelReason(event.target.value)} rows={3} required />
            </div>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={cancelling}>{messages.copy21}</AlertDialogCancel>
            <Button variant="destructive" onClick={() => void confirmCancel()} disabled={!cancelPreview || loadingCancelPreview || cancelling || !cancelReason.trim()}>
              {cancelling ? messages.loading4 : messages.confirm3}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
        </div>
      </section>

      {affectedMembers.length > 0 && (
        <Card className="basis-full">
          <CardHeader><CardTitle>{messages.copy22}{affectedMembers.length})</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-2">
            <p className="text-body-sm text-subtle-foreground">{messages.copy23}</p>
            {affectedMembers.map((member) => (
              <div key={member.paymentId} className="flex flex-col gap-3 rounded-md border border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="truncate text-body-sm font-medium">{member.name} · {member.studentId}</p>
                  <p className="text-caption text-subtle-foreground">{messages.copy24}<MoneyAmount satang={member.netAmountDueSatang} /></p>
                </div>
                <ManualResendButton paymentId={member.paymentId} cohortCode={cohortCode} />
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export function ResumeCollectionCancellationButton({
  cohortCode,
  collectionId,
  reason,
  previewHash,
}: {
  cohortCode: string;
  collectionId: string;
  reason: string;
  previewHash: string;
}) {
  const router = useRouter();
  const [resuming, setResuming] = useState(false);

  async function resumeCancellation() {
    setResuming(true);
    try {
      const response = await fetch(`/api/admin/${cohortCode}/collections/${collectionId}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason, previewHash }),
      });
      const data = await response.json() as { error?: string };
      if (!response.ok) {
        toast.error(data.error ?? messages.errorToast7);
        return;
      }
      toast.success(messages.successToast3);
      router.refresh();
    } catch {
      toast.error(messages.errorToast8);
    } finally {
      setResuming(false);
    }
  }

  return (
    <Button variant="outline" onClick={() => void resumeCancellation()} disabled={resuming}>
      {resuming ? messages.loading5 : messages.text8}
    </Button>
  );
}
