"use client";

import { adminPaymentReviewActionsMessages as messages } from "@/i18n/messages/th/payments/admin";
import { formatMessage } from "@/i18n/format-message";


import { useEffect, useRef, useState } from "react";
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
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { MoneyAmount } from "@/components/ui/money-amount";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import {
  isSlipTransactionReference,
  REFERENCE_USED_WITH_OTHER_BANK,
  REFERENCE_USED_WITH_OTHER_BANK_CODE,
  SLIP_TRANSACTION_REFERENCE_MAX,
} from "@/lib/billing/slip-transaction";
import {
  bahtToSatang,
  formatBaht,
  isValidPositiveAmountBaht,
  MAX_AMOUNT_BAHT,
  MAX_AMOUNT_SATANG,
  satangToBaht,
} from "@/lib/validation/amount";
import { CheckIcon, ChevronRightIcon, Loader2Icon, PencilIcon, PlusIcon, XIcon } from "lucide-react";

function approvalAmountError(value: string): string {
  const trimmed = value.trim();
  const number = Number(trimmed);
  if (number > MAX_AMOUNT_BAHT) {
    return formatMessage(messages.text, { MAX_AMOUNT_SATANG: `${formatBaht(MAX_AMOUNT_SATANG)}` });
  }
  if (/^\d*\.\d{3,}$/.test(trimmed)) {
    return messages.text2;
  }
  if (trimmed && !/^\d*(?:\.\d*)?$/.test(trimmed)) {
    return messages.please;
  }
  return messages.please2;
}

function parseApprovalAmount(value: string): number | null {
  const trimmed = value.trim();
  if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(trimmed)) return null;
  const amount = Number(trimmed);
  return isValidPositiveAmountBaht(amount) ? bahtToSatang(amount) : null;
}

export function PaymentReviewActions({
  paymentId,
  slipSubmissionId,
  cohortCode,
  netAmountDueSatang,
  suggestedPaidAmountSatang,
  transactionUsed,
  referenceUsedWithOtherBank = false,
  needsManualSlipReview,
  ocrReference,
}: {
  paymentId: string;
  slipSubmissionId: string;
  cohortCode: string;
  netAmountDueSatang: number;
  suggestedPaidAmountSatang: number | null;
  transactionUsed: boolean;
  referenceUsedWithOtherBank?: boolean;
  needsManualSlipReview: boolean;
  ocrReference: string | null;
}) {
  const router = useRouter();
  const [approveOpen, setApproveOpen] = useState(false);
  const defaultAmountSatang = suggestedPaidAmountSatang ?? netAmountDueSatang;
  const defaultAmountBaht = String(satangToBaht(defaultAmountSatang));
  const [editingAmount, setEditingAmount] = useState(false);
  const [overrideAmountBaht, setOverrideAmountBaht] = useState("");
  const [reviewedAmountSatang, setReviewedAmountSatang] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [showNote, setShowNote] = useState(false);
  const suggestedReference = ocrReference && isSlipTransactionReference(ocrReference) ? ocrReference : "";
  const [hasManualReference, setHasManualReference] = useState(Boolean(suggestedReference));
  const [referenceId, setReferenceId] = useState(suggestedReference);
  const [bankCode, setBankCode] = useState("");
  const [confirmedBankDeposit, setConfirmedBankDeposit] = useState(false);
  const [manualReason, setManualReason] = useState("");
  // The server can also report the other-bank match for a manually entered reference.
  const [serverFlaggedReference, setServerFlaggedReference] = useState(false);
  const [confirmDistinctReference, setConfirmDistinctReference] = useState(false);
  const needsDistinctConfirm = referenceUsedWithOtherBank || serverFlaggedReference;
  const [rejectionReason, setRejectionReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [approvalError, setApprovalError] = useState("");
  const amountRef = useRef<HTMLInputElement>(null);
  const editAmountRef = useRef<HTMLButtonElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const returnToEditRef = useRef(false);
  const rejectionReasonRef = useRef<HTMLTextAreaElement>(null);
  const distinctReferenceRef = useRef<HTMLDivElement>(null);

  // The warning renders below the fold of a long dialog; bring it and its checkbox into
  // view after the server flags the reference, or the submit appears to do nothing.
  useEffect(() => {
    if (!serverFlaggedReference) return;
    const warning = distinctReferenceRef.current;
    warning?.scrollIntoView({ block: "nearest" });
    warning?.querySelector<HTMLElement>("[role=checkbox]")?.focus();
  }, [serverFlaggedReference]);

  const originalLabel = suggestedPaidAmountSatang != null ? messages.reportedAmount : messages.fallbackAmount;
  const selectedAmountSatang = reviewedAmountSatang ?? parseApprovalAmount(defaultAmountBaht);
  const draftAmountSatang = parseApprovalAmount(overrideAmountBaht);
  const amountToApproveSatang = editingAmount ? draftAmountSatang : selectedAmountSatang;
  const changed = amountToApproveSatang != null && amountToApproveSatang !== defaultAmountSatang;
  const confirmText = selectedAmountSatang == null ? messages.confirm : formatMessage(
    changed ? messages.confirmChangedAmount : messages.confirmAmount,
    { amount: formatBaht(selectedAmountSatang) },
  );

  // Neither initial open nor transition to review focuses a mutating control.
  useEffect(() => {
    if (approveOpen) {
      if (editingAmount) amountRef.current?.focus();
      else if (returnToEditRef.current) {
        returnToEditRef.current = false;
        editAmountRef.current?.focus();
      } else titleRef.current?.focus();
    }
  }, [approveOpen, editingAmount]);

  useEffect(() => {
    if (showNote) noteRef.current?.focus();
  }, [showNote]);

  function resetAmountEdit() {
    setEditingAmount(false);
    setOverrideAmountBaht("");
    setReviewedAmountSatang(null);
    setApprovalError("");
  }

  function handleApproveOpenChange(open: boolean) {
    returnToEditRef.current = false;
    resetAmountEdit();
    if (!open && !note.trim()) setShowNote(false);
    setApproveOpen(open);
  }

  function cancelAmountEdit() {
    returnToEditRef.current = true;
    resetAmountEdit();
  }

  function useOriginalAmount() {
    resetAmountEdit();
    editAmountRef.current?.focus();
  }

  function startAmountEdit() {
    if (submitting) return;
    setOverrideAmountBaht(String(satangToBaht(reviewedAmountSatang ?? defaultAmountSatang)));
    setApprovalError("");
    setEditingAmount(true);
  }

  function reviewAmount(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || !editingAmount || draftAmountSatang == null) return;
    setReviewedAmountSatang(draftAmountSatang === defaultAmountSatang ? null : draftAmountSatang);
    setOverrideAmountBaht("");
    setApprovalError("");
    setEditingAmount(false);
  }

  function focusApprovalAmount() {
    if (editingAmount) amountRef.current?.focus();
    else editAmountRef.current?.focus();
  }

  function resetDistinctReference() {
    setServerFlaggedReference(false);
    setConfirmDistinctReference(false);
  }

  async function approve(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (editingAmount || submitting || transactionUsed || (needsManualSlipReview && !confirmedBankDeposit) ||
        (needsDistinctConfirm && !confirmDistinctReference)) return;
    if (selectedAmountSatang == null) {
      setApprovalError(approvalAmountError(defaultAmountBaht));
      focusApprovalAmount();
      return;
    }
    const amount = satangToBaht(selectedAmountSatang);
    setApprovalError("");
    setSubmitting(true);
    try {
      const res = await fetch(`/api/admin/${cohortCode}/payments/${paymentId}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slipSubmissionId,
          paidAmountBaht: amount,
          note: note.trim() || null,
          ...(needsDistinctConfirm && confirmDistinctReference && { confirmDistinctReference: true }),
          ...(needsManualSlipReview && {
            manualSlipReview: {
              confirmedBankDeposit,
              ...(hasManualReference
                ? { transaction: { bankCode: bankCode.trim(), referenceId: referenceId.trim() } }
                : { reason: manualReason.trim() }),
            },
          }),
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; code?: string };
      if (!res.ok || !data.ok) {
        const message = data.error ?? messages.message;
        if (data.code === REFERENCE_USED_WITH_OTHER_BANK_CODE) {
          // Keep the dialog open so the admin can compare and explicitly confirm.
          setServerFlaggedReference(true);
          setConfirmDistinctReference(false);
          return;
        }
        if (res.status === 400 && /ยอด|จำนวนเงิน/.test(message)) {
          setApprovalError(message);
          focusApprovalAmount();
        } else {
          toast.error(message);
        }
        router.refresh();
        return;
      }
      toast.success(messages.successToast);
      handleApproveOpenChange(false);
      router.refresh();
    } catch {
      toast.error(messages.errorToast);
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  async function reject() {
    if (rejectionReason.trim() === "") {
      toast.error(messages.errorToast2);
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`/api/admin/${cohortCode}/payments/${paymentId}/reject`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slipSubmissionId, rejectionReason: rejectionReason.trim() }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        toast.error(data.error ?? messages.errorToast3);
        router.refresh();
        return;
      }
      toast.success(messages.successToast2);
      router.refresh();
    } catch {
      toast.error(messages.errorToast4);
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div aria-live="polite" className="rounded-md border border-border bg-muted/30 p-3">
        <div className="flex items-center justify-between gap-4">
          <span className="text-body-sm font-medium">{messages.copy}</span>
          {amountToApproveSatang != null ? <MoneyAmount satang={amountToApproveSatang} /> : <span>—</span>}
        </div>
        <p className="mt-1 text-caption text-subtle-foreground">
          <ApprovalOutcomeMessage amountSatang={amountToApproveSatang} dueSatang={netAmountDueSatang} />
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
      <Dialog open={approveOpen} onOpenChange={handleApproveOpenChange}>
        <DialogTrigger disabled={transactionUsed} render={<Button size="sm" />}>{messages.approve}</DialogTrigger>
        <DialogContent initialFocus={titleRef} className="flex min-h-0 flex-col gap-4 overflow-hidden sm:max-w-md">
          <DialogHeader className="shrink-0 pr-7">
            <DialogTitle ref={titleRef} tabIndex={-1} className="text-h3 outline-none">{editingAmount ? messages.editTitle : messages.copy2}</DialogTitle>
            <DialogDescription className="sr-only">{editingAmount ? messages.editAmountHint : messages.reviewDescription}</DialogDescription>
          </DialogHeader>
          {editingAmount ? (
            <form key="edit-amount" onSubmit={reviewAmount} className="flex min-h-0 flex-col gap-3">
              <div id="approve-edit-body" className="flex min-h-0 min-w-0 flex-col gap-4 overflow-y-auto overscroll-contain p-1 -m-1">
                <div className="flex flex-col gap-2">
                  <div id="approve-original-amount" className="flex items-baseline justify-between gap-2 text-body-sm text-muted-foreground">
                    <span>{originalLabel}</span><MoneyAmount satang={defaultAmountSatang} />
                  </div>
                  <Label htmlFor="approve-amount">{messages.copy5}</Label>
                  <Input ref={amountRef} id="approve-amount" type="text" inputMode="decimal" autoComplete="off" value={overrideAmountBaht}
                    onChange={(event) => { setOverrideAmountBaht(event.target.value); setApprovalError(""); }}
                    aria-invalid={draftAmountSatang == null} aria-describedby={draftAmountSatang == null ? "approve-original-amount approve-amount-outcome approve-amount-edit-hint approve-amount-error" : "approve-original-amount approve-amount-outcome approve-amount-edit-hint"}
                    className="h-14 font-money text-h2 md:text-h2 text-right" />
                  <p id="approve-amount-edit-hint" className="text-caption text-muted-foreground">{messages.editAmountHint}</p>
                  {draftAmountSatang == null && <p id="approve-amount-error" role="alert" className="text-body-sm text-destructive">{approvalAmountError(overrideAmountBaht)}</p>}
                </div>
                <div id="approve-amount-outcome" aria-live="polite" className="flex flex-col gap-2 rounded-md bg-muted/40 p-3 text-body-sm">
                  <div className="flex items-baseline justify-between gap-2 text-muted-foreground">
                    <span>{messages.copy3}</span><MoneyAmount satang={netAmountDueSatang} />
                  </div>
                  {changed && draftAmountSatang != null && <div className="flex items-baseline justify-between gap-2 text-muted-foreground"><span>{messages.amountDifference}</span><MoneyAmount satang={draftAmountSatang - defaultAmountSatang} showPlus /></div>}
                  <div className="border-t border-border pt-2 font-medium"><ApprovalOutcomeMessage amountSatang={draftAmountSatang} dueSatang={netAmountDueSatang} /></div>
                </div>
              </div>
              <DialogFooter className="grid shrink-0 grid-cols-[auto_minmax(0,1fr)] gap-2 bg-popover">
                <Button type="button" variant="outline" onClick={cancelAmountEdit} className="min-h-11 h-auto whitespace-normal px-3">{messages.cancelAmountEdit}</Button>
                <Button type="submit" disabled={draftAmountSatang == null || submitting} className="min-h-11 h-auto whitespace-normal">{messages.reviewAmount}<ChevronRightIcon aria-hidden /></Button>
              </DialogFooter>
            </form>
          ) : (
          <form key="review-amount" onSubmit={approve} className="flex min-h-0 flex-col gap-3" onKeyDown={(event) => {
            // Do not implicitly approve from a text field using Enter.
            if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault();
          }}>
            <div id="approve-review-body" className="flex min-h-0 min-w-0 flex-col gap-4 overflow-y-auto overscroll-contain p-1 -m-1">
              <section id="approve-amount-outcome" aria-live="polite" className="flex flex-col gap-3 rounded-md border border-border bg-muted/25 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-caption text-muted-foreground">{changed ? messages.newAmount : messages.copy}</p>
                    {selectedAmountSatang != null ? <MoneyAmount satang={selectedAmountSatang} numberClassName="text-h1" currencyClassName="text-h3 text-muted-foreground" /> : <span className="text-h1 text-muted-foreground">—</span>}
                  </div>
                  <Button ref={editAmountRef} type="button" variant="outline" size="sm" disabled={submitting} onClick={startAmountEdit} className="min-h-11 shrink-0"><PencilIcon aria-hidden />{messages.editAmount}</Button>
                </div>
                <div className="flex flex-col gap-1 text-body-sm text-muted-foreground">
                  {changed ? (
                    <div id="approve-original-amount" className="flex items-baseline justify-between gap-2"><span>{originalLabel}</span><MoneyAmount satang={defaultAmountSatang} /></div>
                  ) : (
                    <p id="approve-original-amount">{suggestedPaidAmountSatang != null ? messages.sourceSelected : messages.fallbackSource}</p>
                  )}
                  {(changed || selectedAmountSatang !== netAmountDueSatang) && <div className="flex items-baseline justify-between gap-2"><span>{messages.copy3}</span><MoneyAmount satang={netAmountDueSatang} /></div>}
                  {changed && selectedAmountSatang != null && <div className="flex items-baseline justify-between gap-2"><span>{messages.amountDifference}</span><MoneyAmount satang={selectedAmountSatang - defaultAmountSatang} showPlus /></div>}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-body-sm">
                  <p className="font-medium"><ApprovalOutcomeMessage amountSatang={selectedAmountSatang} dueSatang={netAmountDueSatang} /></p>
                  {changed && <Button type="button" variant="ghost" size="sm" disabled={submitting} onClick={useOriginalAmount} className="min-h-11 -my-1">{messages.useOriginalAmount}</Button>}
                </div>
                {approvalError && <p role="alert" className="text-body-sm text-destructive">{approvalError}</p>}
              </section>
              {needsManualSlipReview && (
                <fieldset className="flex min-w-0 flex-col gap-2">
                  <legend className="text-h4">{messages.copy7}</legend>
                  <p className="text-caption text-muted-foreground">{messages.copy8}</p>
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 text-body-sm">
                    <Checkbox checked={hasManualReference} onCheckedChange={setHasManualReference} />{messages.ariaLabel}</label>
                  {hasManualReference ? (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
                      <div className="flex min-w-0 flex-col gap-1.5">
                        <Label htmlFor="approve-bank-code">{messages.copy9}</Label>
                        <Input id="approve-bank-code" inputMode="numeric" pattern="[0-9]{3}" maxLength={3} placeholder={messages.placeholder} value={bankCode} onChange={(event) => { setBankCode(event.target.value); resetDistinctReference(); }} required />
                      </div>
                      <div className="flex min-w-0 flex-col gap-1.5">
                        <Label htmlFor="approve-reference">{messages.copy10}</Label>
                        <Input id="approve-reference" autoCapitalize="off" spellCheck={false} maxLength={SLIP_TRANSACTION_REFERENCE_MAX} value={referenceId} onChange={(event) => { setReferenceId(event.target.value); resetDistinctReference(); }} required />
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="approve-no-reference-reason">{messages.copy11}</Label>
                      <Textarea id="approve-no-reference-reason" value={manualReason} onChange={(event) => setManualReason(event.target.value)} maxLength={1000} rows={2} className="min-h-16" required />
                    </div>
                  )}
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md bg-muted/40 px-3 py-2 text-body-sm font-medium">
                    <Checkbox checked={confirmedBankDeposit} onCheckedChange={setConfirmedBankDeposit} />{messages.ariaLabel2}</label>
                </fieldset>
              )}
              {needsDistinctConfirm && (
                <div ref={distinctReferenceRef} className="flex flex-col gap-1 rounded-md border border-warning/40 p-3">
                  <p role="alert" className="text-body-sm text-warning-foreground">{REFERENCE_USED_WITH_OTHER_BANK}</p>
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 text-body-sm">
                    <Checkbox checked={confirmDistinctReference} onCheckedChange={setConfirmDistinctReference} />{messages.ariaLabel3}</label>
                </div>
              )}
              {showNote || note ? (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="approve-note">{messages.copy6}</Label>
                  <Textarea ref={noteRef} id="approve-note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} className="min-h-16" />
                </div>
              ) : (
                <Button type="button" variant="ghost" className="min-h-11 w-fit" onClick={() => setShowNote(true)}><PlusIcon aria-hidden />{messages.addNote}</Button>
              )}
            </div>
            <DialogFooter className="grid shrink-0 grid-cols-[auto_minmax(0,1fr)] gap-2 bg-popover">
              <Button type="button" variant="outline" disabled={submitting} onClick={() => handleApproveOpenChange(false)} className="min-h-11 h-auto whitespace-normal px-3">{messages.cancel}</Button>
              <Button type="submit" aria-label={submitting ? messages.saving : confirmText} disabled={submitting || selectedAmountSatang == null || transactionUsed || (needsManualSlipReview && !confirmedBankDeposit) ||
                (needsDistinctConfirm && !confirmDistinctReference)} className="w-full min-h-11 h-auto flex-wrap gap-1.5 whitespace-normal px-3 text-center">
                {submitting ? (
                  <>
                    <Loader2Icon className="animate-spin" aria-hidden />{messages.saving}</>
                ) : (
                  <>
                    <CheckIcon aria-hidden className="hidden sm:inline" /><span>{messages.approve}</span>{selectedAmountSatang != null && <MoneyAmount satang={selectedAmountSatang} />}</>
                )}
              </Button>
            </DialogFooter>
          </form>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog>
        <AlertDialogTrigger render={<Button size="sm" variant="destructive" />}>{messages.reject}</AlertDialogTrigger>
        <AlertDialogContent initialFocus={rejectionReasonRef}>
          <AlertDialogHeader>
            <AlertDialogTitle>{messages.copy12}</AlertDialogTitle>
            <AlertDialogDescription>{messages.copy13}</AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="reject-reason">{messages.reason}</Label>
            <Textarea
              ref={rejectionReasonRef}
              id="reject-reason"
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
              placeholder={messages.placeholder2}
              rows={3}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>{messages.cancel}</AlertDialogCancel>
            <AlertDialogAction onClick={reject} disabled={submitting || rejectionReason.trim() === ""}>
              {submitting ? (
                <>
                  <Loader2Icon className="animate-spin" aria-hidden />{messages.saving}</>
              ) : (
                <>
                  <XIcon aria-hidden />{messages.confirm2}</>
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      </div>
    </div>
  );
}

function ApprovalOutcomeMessage({ amountSatang, dueSatang }: { amountSatang: number | null; dueSatang: number }) {
  if (amountSatang == null) return <>{messages.copy14}</>;
  const differenceSatang = amountSatang - dueSatang;
  if (differenceSatang < 0) {
    return (
      <>{messages.copy15}<MoneyAmount satang={Math.abs(differenceSatang)} />{messages.copy16}
      </>
    );
  }
  if (differenceSatang > 0) {
    return (
      <>{messages.copy17}<MoneyAmount satang={differenceSatang} />{messages.copy18}
      </>
    );
  }
  return <>{messages.copy19}</>;
}
