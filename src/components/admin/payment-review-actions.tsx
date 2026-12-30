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
import { CheckIcon, Loader2Icon, XIcon } from "lucide-react";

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

  function resetAmountEdit() {
    setEditingAmount(false);
    setOverrideAmountBaht("");
    setReviewedAmountSatang(null);
    setApprovalError("");
  }

  function handleApproveOpenChange(open: boolean) {
    returnToEditRef.current = false;
    resetAmountEdit();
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
        <DialogContent initialFocus={titleRef} className="flex min-h-0 flex-col gap-3 overflow-hidden">
          <DialogHeader className="shrink-0 pr-7">
            <DialogTitle ref={titleRef} tabIndex={-1} className="outline-none">{editingAmount ? messages.editTitle : messages.copy2}</DialogTitle>
            <DialogDescription>{messages.copy3}<MoneyAmount satang={netAmountDueSatang} /></DialogDescription>
          </DialogHeader>
          {editingAmount ? (
            <form key="edit-amount" onSubmit={reviewAmount} className="flex min-h-0 flex-col gap-3">
              <div id="approve-edit-body" className="flex min-h-0 min-w-0 flex-col gap-3 overflow-y-auto overscroll-contain p-1 -m-1">
                <div className="flex flex-col gap-1.5">
                  <p id="approve-original-amount" className="text-caption text-subtle-foreground">{originalLabel} <MoneyAmount satang={defaultAmountSatang} /></p>
                  <Label htmlFor="approve-amount">{messages.copy5}</Label>
                  <Input ref={amountRef} id="approve-amount" type="text" inputMode="decimal" autoComplete="off" value={overrideAmountBaht}
                    onChange={(event) => { setOverrideAmountBaht(event.target.value); setApprovalError(""); }}
                    aria-invalid={draftAmountSatang == null} aria-describedby={draftAmountSatang == null ? "approve-original-amount approve-amount-outcome approve-amount-edit-hint approve-amount-error" : "approve-original-amount approve-amount-outcome approve-amount-edit-hint"}
                    className="font-money" />
                  <p id="approve-amount-edit-hint" className="text-caption text-subtle-foreground">{messages.editAmountHint}</p>
                  {draftAmountSatang == null && <p id="approve-amount-error" role="alert" className="text-body-sm text-destructive">{approvalAmountError(overrideAmountBaht)}</p>}
                </div>
                <div id="approve-amount-outcome" aria-live="polite" className="rounded-md border border-border bg-muted/30 p-3 text-body-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">{messages.copy4}</span>
                    {draftAmountSatang != null ? <MoneyAmount satang={draftAmountSatang} /> : <span>—</span>}
                  </div>
                  {changed && draftAmountSatang != null && <p className="mt-1 text-caption text-subtle-foreground">{messages.amountDifference} <MoneyAmount satang={draftAmountSatang - defaultAmountSatang} showPlus /></p>}
                  <p className="mt-1 text-caption text-subtle-foreground"><ApprovalOutcomeMessage amountSatang={draftAmountSatang} dueSatang={netAmountDueSatang} /></p>
                </div>
              </div>
              <DialogFooter className="grid shrink-0 grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] gap-2 bg-popover">
                <Button type="button" variant="outline" onClick={cancelAmountEdit} className="min-h-12 h-auto whitespace-normal">{messages.cancelAmountEdit}</Button>
                <Button type="submit" disabled={draftAmountSatang == null || submitting} className="min-h-12 h-auto whitespace-normal">{messages.reviewAmount}</Button>
              </DialogFooter>
            </form>
          ) : (
          <form key="review-amount" onSubmit={approve} className="flex min-h-0 flex-col gap-3" onKeyDown={(event) => {
            // Do not implicitly approve from a text field using Enter.
            if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault();
          }}>
            <div id="approve-review-body" className="flex min-h-0 min-w-0 flex-col gap-4 overflow-y-auto overscroll-contain p-1 -m-1">
              <div id="approve-amount-outcome" aria-live="polite" className="rounded-md border border-border bg-muted/30 p-3 text-body-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">{messages.copy4}</span>
                  {selectedAmountSatang != null ? <MoneyAmount satang={selectedAmountSatang} numberClassName="text-h3" /> : <span>—</span>}
                </div>
                <p id="approve-original-amount" className="mt-1 text-caption text-subtle-foreground">
                  {originalLabel} <MoneyAmount satang={defaultAmountSatang} />
                  {changed && selectedAmountSatang != null && <> · {messages.amountDifference} <MoneyAmount satang={selectedAmountSatang - defaultAmountSatang} showPlus /></>}
                </p>
                <p className="mt-1 text-caption text-subtle-foreground">
                  <ApprovalOutcomeMessage amountSatang={selectedAmountSatang} dueSatang={netAmountDueSatang} />
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Button ref={editAmountRef} type="button" variant="outline" size="sm" disabled={submitting} onClick={startAmountEdit} className="min-h-11">{messages.editAmount}</Button>
                  {changed && <Button type="button" variant="ghost" size="sm" disabled={submitting} onClick={useOriginalAmount} className="min-h-11">{messages.useOriginalAmount}</Button>}
                </div>
                {approvalError && <p role="alert" className="mt-2 text-body-sm text-destructive">{approvalError}</p>}
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="approve-note">{messages.copy6}</Label>
                <Textarea id="approve-note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
              </div>
              {needsManualSlipReview && (
                <fieldset className="flex min-w-0 flex-col gap-3 rounded-md border border-border p-3">
                  <legend className="px-1 text-body-sm font-medium">{messages.copy7}</legend>
                  <p className="text-caption text-subtle-foreground">{messages.copy8}</p>
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 text-body-sm">
                    <Checkbox aria-label={messages.ariaLabel} checked={hasManualReference} onCheckedChange={setHasManualReference} />{messages.ariaLabel}</label>
                  {hasManualReference ? (
                    <div className="flex flex-col gap-3">
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="approve-bank-code">{messages.copy9}</Label>
                        <Input id="approve-bank-code" inputMode="numeric" pattern="[0-9]{3}" maxLength={3} placeholder={messages.placeholder} value={bankCode} onChange={(event) => { setBankCode(event.target.value); resetDistinctReference(); }} required />
                      </div>
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="approve-reference">{messages.copy10}</Label>
                        <Input id="approve-reference" autoCapitalize="off" spellCheck={false} maxLength={SLIP_TRANSACTION_REFERENCE_MAX} value={referenceId} onChange={(event) => { setReferenceId(event.target.value); resetDistinctReference(); }} required />
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="approve-no-reference-reason">{messages.copy11}</Label>
                      <Textarea id="approve-no-reference-reason" value={manualReason} onChange={(event) => setManualReason(event.target.value)} maxLength={1000} rows={2} required />
                    </div>
                  )}
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 text-body-sm">
                    <Checkbox aria-label={messages.ariaLabel2} checked={confirmedBankDeposit} onCheckedChange={setConfirmedBankDeposit} />{messages.ariaLabel2}</label>
                </fieldset>
              )}
              {needsDistinctConfirm && (
                <div ref={distinctReferenceRef} className="flex flex-col gap-1 rounded-md border border-warning/40 p-3">
                  <p role="alert" className="text-body-sm text-warning-foreground">{REFERENCE_USED_WITH_OTHER_BANK}</p>
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 text-body-sm">
                    <Checkbox aria-label={messages.ariaLabel3} checked={confirmDistinctReference} onCheckedChange={setConfirmDistinctReference} />{messages.ariaLabel3}</label>
                </div>
              )}
            </div>
            <DialogFooter className="grid shrink-0 grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] gap-2 bg-popover">
              <Button type="button" variant="outline" disabled={submitting} onClick={() => handleApproveOpenChange(false)} className="min-h-12 h-auto whitespace-normal">{messages.cancel}</Button>
              <Button type="submit" disabled={submitting || selectedAmountSatang == null || transactionUsed || (needsManualSlipReview && !confirmedBankDeposit) ||
                (needsDistinctConfirm && !confirmDistinctReference)} className="w-full min-h-12 h-auto whitespace-normal text-center">
                {submitting ? (
                  <>
                    <Loader2Icon className="animate-spin" aria-hidden />{messages.saving}</>
                ) : (
                  <>
                    <CheckIcon aria-hidden />{confirmText}</>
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
      <>{messages.copy15}<MoneyAmount satang={Math.abs(differenceSatang)} />{messages.copy16}<MoneyAmount satang={Math.abs(differenceSatang)} />
      </>
    );
  }
  if (differenceSatang > 0) {
    return (
      <>{messages.copy17}<MoneyAmount satang={differenceSatang} />{messages.copy18}<MoneyAmount satang={differenceSatang} />
      </>
    );
  }
  return <>{messages.copy19}</>;
}
