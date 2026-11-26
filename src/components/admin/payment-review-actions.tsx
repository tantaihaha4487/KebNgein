"use client";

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
    return `ยอดที่จ่ายจริงต้องไม่เกิน ${formatBaht(MAX_AMOUNT_SATANG)} บาท`;
  }
  if (validity?.stepMismatch) {
    return "ยอดที่จ่ายจริงต้องมีทศนิยมไม่เกิน 2 ตำแหน่ง";
  }
  if (validity?.badInput) {
    return "กรุณากรอกยอดที่จ่ายจริงเป็นตัวเลข";
  }
  return "กรุณากรอกยอดที่จ่ายจริงให้มากกว่า 0 บาท";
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
  const [paidAmountBaht, setPaidAmountBaht] = useState(
    String(satangToBaht(suggestedPaidAmountSatang ?? netAmountDueSatang))
  );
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

  function resetDistinctReference() {
    setServerFlaggedReference(false);
    setConfirmDistinctReference(false);
  }

  async function approve(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (transactionUsed || (needsManualSlipReview && !confirmedBankDeposit) ||
        (needsDistinctConfirm && !confirmDistinctReference)) return;
    const amount = Number(paidAmountBaht);
    if (!isValidPositiveAmountBaht(amount)) {
      setApprovalError(approvalAmountError(amountRef.current?.validity));
      amountRef.current?.focus();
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
        const message = data.error ?? "อนุมัติไม่สำเร็จ กรุณาตรวจสอบสถานะล่าสุด";
        if (data.code === REFERENCE_USED_WITH_OTHER_BANK_CODE) {
          // Keep the dialog open so the admin can compare and explicitly confirm.
          setServerFlaggedReference(true);
          setConfirmDistinctReference(false);
          return;
        }
        if (res.status === 400 && /ยอด|จำนวนเงิน/.test(message)) {
          setApprovalError(message);
          amountRef.current?.focus();
        } else {
          toast.error(message);
        }
        router.refresh();
        return;
      }
      toast.success("อนุมัติการชำระเงินแล้ว");
      setApproveOpen(false);
      router.refresh();
    } catch {
      toast.error("อนุมัติไม่สำเร็จ กรุณาลองใหม่อีกครั้ง");
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  async function reject() {
    if (rejectionReason.trim() === "") {
      toast.error("กรุณาระบุเหตุผลที่ปฏิเสธ");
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
        toast.error(data.error ?? "ปฏิเสธไม่สำเร็จ");
        router.refresh();
        return;
      }
      toast.success("ปฏิเสธรายการแล้ว");
      router.refresh();
    } catch {
      toast.error("ปฏิเสธรายการไม่สำเร็จ กรุณาลองใหม่อีกครั้ง");
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div aria-live="polite" className="rounded-md border border-border bg-muted/30 p-3">
        <div className="flex items-center justify-between gap-4">
          <span className="text-body-sm font-medium">ยอดที่จะอนุมัติ</span>
          {amountToApproveSatang != null ? <MoneyAmount satang={amountToApproveSatang} /> : <span>—</span>}
        </div>
        <p className="mt-1 text-caption text-subtle-foreground">
          <ApprovalOutcomeMessage amountSatang={amountToApproveSatang} dueSatang={netAmountDueSatang} />
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
      <Dialog open={approveOpen} onOpenChange={setApproveOpen}>
        <DialogTrigger disabled={transactionUsed} render={<Button size="sm" />}>อนุมัติ</DialogTrigger>
        <DialogContent initialFocus={amountRef}>
          <DialogHeader>
            <DialogTitle>อนุมัติการชำระเงิน</DialogTitle>
            <DialogDescription>
              ยอดที่ต้องจ่าย <MoneyAmount satang={netAmountDueSatang} />
            </DialogDescription>
            <div id="approve-amount-outcome" aria-live="polite" className="rounded-md border border-border bg-muted/30 p-3 text-body-sm">
              <div className="flex items-center justify-between gap-4">
                <span className="font-medium">ยอดที่จะบันทึก</span>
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
                <Label htmlFor="approve-amount">ยอดที่จ่ายจริง (฿)</Label>
                <Input
                  ref={amountRef}
                  id="approve-amount"
                  type="number"
                  min="0.01"
                  max={MAX_AMOUNT_BAHT}
                  step="0.01"
                  inputMode="decimal"
                  value={paidAmountBaht}
                  onChange={(e) => {
                    setPaidAmountBaht(e.target.value);
                    setApprovalError("");
                  }}
                  onInvalid={(event) => setApprovalError(approvalAmountError(event.currentTarget.validity))}
                  aria-invalid={Boolean(approvalError)}
                  aria-describedby={[
                    approvalError ? "approve-amount-error" : "",
                    "approve-amount-outcome",
                  ].filter(Boolean).join(" ") || undefined}
                  className="font-money"
                  required
                />
                {approvalError && <p id="approve-amount-error" role="alert" className="text-body-sm text-destructive">{approvalError}</p>}
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="approve-note">หมายเหตุ (ถ้ามี)</Label>
                <Textarea id="approve-note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
              </div>
              {needsManualSlipReview && (
                <fieldset className="flex min-w-0 flex-col gap-3 rounded-md border border-border p-3">
                  <legend className="px-1 text-body-sm font-medium">ตรวจเลขรายการด้วยตนเอง</legend>
                  <p className="text-caption text-subtle-foreground">เทียบกับรายการเงินเข้าในแอปธนาคารก่อนยืนยัน</p>
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 text-body-sm">
                    <Checkbox aria-label="ระบุเลขรายการที่ตรวจสอบได้" checked={hasManualReference} onCheckedChange={setHasManualReference} />
                    ระบุเลขรายการที่ตรวจสอบได้
                  </label>
                  {hasManualReference ? (
                    <div className="flex flex-col gap-3">
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="approve-bank-code">รหัสธนาคารต้นทาง</Label>
                        <Input id="approve-bank-code" inputMode="numeric" pattern="[0-9]{3}" maxLength={3} placeholder="เช่น 004 สำหรับกสิกรไทย" value={bankCode} onChange={(event) => { setBankCode(event.target.value); resetDistinctReference(); }} required />
                      </div>
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="approve-reference">เลขรายการโอน</Label>
                        <Input id="approve-reference" autoCapitalize="off" spellCheck={false} maxLength={SLIP_TRANSACTION_REFERENCE_MAX} value={referenceId} onChange={(event) => { setReferenceId(event.target.value); resetDistinctReference(); }} required />
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="approve-no-reference-reason">เหตุผลที่อนุมัติโดยไม่มีเลขรายการ</Label>
                      <Textarea id="approve-no-reference-reason" value={manualReason} onChange={(event) => setManualReason(event.target.value)} maxLength={1000} rows={2} required />
                    </div>
                  )}
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 text-body-sm">
                    <Checkbox aria-label="ตรวจสอบยอดเงินเข้าแล้ว" checked={confirmedBankDeposit} onCheckedChange={setConfirmedBankDeposit} />
                    ตรวจสอบยอดเงินเข้าแล้ว
                  </label>
                </fieldset>
              )}
              {needsDistinctConfirm && (
                <div ref={distinctReferenceRef} className="flex flex-col gap-1 rounded-md border border-warning/40 p-3">
                  <p role="alert" className="text-body-sm text-warning-foreground">{REFERENCE_USED_WITH_OTHER_BANK}</p>
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 text-body-sm">
                    <Checkbox aria-label="ตรวจแล้วว่าเป็นคนละรายการโอน" checked={confirmDistinctReference} onCheckedChange={setConfirmDistinctReference} />
                    ตรวจแล้วว่าเป็นคนละรายการโอน
                  </label>
                </div>
              )}
            </div>
            <DialogFooter>
              <Button type="submit" disabled={submitting || transactionUsed || (needsManualSlipReview && !confirmedBankDeposit) ||
                (needsDistinctConfirm && !confirmDistinctReference)} className="w-full">
                {submitting ? (
                  <>
                    <Loader2Icon className="animate-spin" aria-hidden />
                    กำลังบันทึก...
                  </>
                ) : (
                  <>
                    <CheckIcon aria-hidden />
                    ยืนยันอนุมัติ
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog>
        <AlertDialogTrigger render={<Button size="sm" variant="destructive" />}>ปฏิเสธ</AlertDialogTrigger>
        <AlertDialogContent initialFocus={rejectionReasonRef}>
          <AlertDialogHeader>
            <AlertDialogTitle>ปฏิเสธสลิปนี้</AlertDialogTitle>
            <AlertDialogDescription>สมาชิกจะเห็นเหตุผลนี้และสามารถส่งสลิปใหม่ได้</AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="reject-reason">เหตุผล</Label>
            <Textarea
              ref={rejectionReasonRef}
              id="reject-reason"
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
              placeholder="เช่น ยอดโอนไม่ตรง หรือสลิปไม่ชัดเจน"
              rows={3}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
            <AlertDialogAction onClick={reject} disabled={submitting || rejectionReason.trim() === ""}>
              {submitting ? (
                <>
                  <Loader2Icon className="animate-spin" aria-hidden />
                  กำลังบันทึก...
                </>
              ) : (
                <>
                  <XIcon aria-hidden />
                  ยืนยันปฏิเสธ
                </>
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
  if (amountSatang == null) return <>กรอกยอดที่จ่ายจริงเพื่อดูผลที่จะบันทึก</>;
  const differenceSatang = amountSatang - dueSatang;
  if (differenceSatang < 0) {
    return (
      <>
        ยอดนี้ต่ำกว่ายอดที่ต้องจ่าย <MoneyAmount satang={Math.abs(differenceSatang)} /> — หากยืนยัน จะเพิ่มยอดค้างส่วนตัว <MoneyAmount satang={Math.abs(differenceSatang)} />
      </>
    );
  }
  if (differenceSatang > 0) {
    return (
      <>
        ยอดนี้สูงกว่ายอดที่ต้องจ่าย <MoneyAmount satang={differenceSatang} /> — หากยืนยัน จะเพิ่มเครดิตคงเหลือ <MoneyAmount satang={differenceSatang} />
      </>
    );
  }
  return <>ยอดตรงกับยอดที่ต้องจ่าย — เครดิตและยอดค้างไม่เปลี่ยน</>;
}
