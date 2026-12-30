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

function approvalAmountError(validity?: ValidityState): string {
  if (validity?.rangeOverflow) {
    return formatMessage(messages.text, { MAX_AMOUNT_SATANG: `${formatBaht(MAX_AMOUNT_SATANG)}` });
  }
  if (validity?.stepMismatch) {
    return messages.text2;
  }
  if (validity?.badInput) {
    return messages.please;
  }
  return messages.please2;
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
  const paidAmountBaht = editingAmount ? overrideAmountBaht : defaultAmountBaht;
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
  const editAmountRef = useRef<HTMLElement>(null);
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

  const enteredBaht = Number(paidAmountBaht);
  const amountToApproveSatang = isValidPositiveAmountBaht(enteredBaht)
    ? bahtToSatang(enteredBaht)
    : null;

  function resetAmountEdit() {
    setEditingAmount(false);
    setOverrideAmountBaht("");
    setApprovalError("");
  }

  function handleApproveOpenChange(open: boolean) {
    resetAmountEdit();
    setApproveOpen(open);
  }

  function handleAmountEditChange(checked: boolean) {
    setEditingAmount(checked);
    setOverrideAmountBaht(checked ? defaultAmountBaht : "");
    setApprovalError("");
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
    if (submitting || transactionUsed || (needsManualSlipReview && !confirmedBankDeposit) ||
        (needsDistinctConfirm && !confirmDistinctReference)) return;
    const amount = Number(paidAmountBaht);
    if (!isValidPositiveAmountBaht(amount)) {
      setApprovalError(approvalAmountError(amountRef.current?.validity));
      focusApprovalAmount();
      return;
    }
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
        <DialogContent initialFocus={editAmountRef}>
          <DialogHeader>
            <DialogTitle>{messages.copy2}</DialogTitle>
            <DialogDescription>{messages.copy3}<MoneyAmount satang={netAmountDueSatang} />
            </DialogDescription>
            <div id="approve-amount-outcome" aria-live="polite" className="rounded-md border border-border bg-muted/30 p-3 text-body-sm">
              <div className="flex items-center justify-between gap-4">
                <span className="font-medium">{messages.copy4}</span>
                {amountToApproveSatang != null ? <MoneyAmount satang={amountToApproveSatang} /> : <span>—</span>}
              </div>
              <p className="mt-1 text-caption text-subtle-foreground">
                <ApprovalOutcomeMessage amountSatang={amountToApproveSatang} dueSatang={netAmountDueSatang} />
              </p>
            </div>
          </DialogHeader>
          <form onSubmit={approve}>
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="approve-amount">{messages.copy5}</Label>
                <Input
                  ref={amountRef}
                  id="approve-amount"
                  type="number"
                  min="0.01"
                  max={MAX_AMOUNT_BAHT}
                  step="0.01"
                  inputMode="decimal"
                  value={paidAmountBaht}
                  readOnly={!editingAmount || submitting}
                  onChange={(e) => {
                    if (!editingAmount || submitting) return;
                    setOverrideAmountBaht(e.target.value);
                    setApprovalError("");
                  }}
                  onInvalid={(event) => setApprovalError(approvalAmountError(event.currentTarget.validity))}
                  aria-invalid={Boolean(approvalError)}
                  aria-describedby={[
                    approvalError ? "approve-amount-error" : "",
                    "approve-amount-outcome",
                    "approve-amount-edit-hint",
                  ].filter(Boolean).join(" ") || undefined}
                  className={editingAmount ? "font-money" : "font-money bg-muted/30"}
                  required={editingAmount}
                />
                <label className="flex min-h-11 cursor-pointer items-center gap-3 text-body-sm">
                  <Checkbox
                    ref={editAmountRef}
                    aria-label={messages.editAmount}
                    aria-describedby="approve-amount-edit-hint"
                    checked={editingAmount}
                    disabled={submitting}
                    onCheckedChange={handleAmountEditChange}
                  />
                  {messages.editAmount}
                </label>
                <p id="approve-amount-edit-hint" className="text-caption text-subtle-foreground">
                  {editingAmount ? (
                    <>{messages.originalAmount}<MoneyAmount satang={defaultAmountSatang} />{messages.resetAmountHint}</>
                  ) : messages.lockedAmountHint}
                </p>
                {approvalError && <p id="approve-amount-error" role="alert" className="text-body-sm text-destructive">{approvalError}</p>}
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
            <DialogFooter>
              <Button type="submit" disabled={submitting || transactionUsed || (needsManualSlipReview && !confirmedBankDeposit) ||
                (needsDistinctConfirm && !confirmDistinctReference)} className="w-full">
                {submitting ? (
                  <>
                    <Loader2Icon className="animate-spin" aria-hidden />{messages.saving}</>
                ) : (
                  <>
                    <CheckIcon aria-hidden />{messages.confirm}</>
                )}
              </Button>
            </DialogFooter>
          </form>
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
