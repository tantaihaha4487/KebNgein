"use client";

import { adminUrgentCollectionFormMessages as messages } from "@/i18n/messages/th/admin/admin";
import { formatMessage } from "@/i18n/format-message";


import { useRef, useState } from "react";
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
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { DateInput } from "@/components/ui/date-input";
import { Label } from "@/components/ui/label";
import { MoneyAmount } from "@/components/ui/money-amount";
import { Textarea } from "@/components/ui/textarea";
import { formatAdminDateInputValue } from "@/components/admin/admin-date-format";
import { TIMEZONE } from "@/lib/constants";
import { bahtToSatang, isValidPositiveAmountBaht } from "@/lib/validation/amount";

import { PaymentDestinationChoice, PaymentDestinationDetails } from "@/components/admin/payment-destination-choice";
import { paymentDestinationUi as destinationCopy } from "@/i18n/messages/th/admin/payment-destination";
import type { PaymentDestinationSource, PaymentDestinationSummary } from "@/lib/payment-destination/types";

type UrgentRequest = {
  title: string;
  reason: string;
  amountBaht: string;
  dueDate: string;
  paymentDestinationSource: PaymentDestinationSource;
};

type PreviewResult = {
  request: UrgentRequest;
  paymentDestination: PaymentDestinationSummary;
  destinationHash: string | null;
  memberCount: number;
  totalAmountSatang: number;
  emailPreview: { subject: string; body: string };
};

function defaultDueDate(daysFromToday: number): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "0";
  const date = new Date(Date.UTC(Number(part("year")), Number(part("month")) - 1, Number(part("day")) + daysFromToday));
  return date.toISOString().slice(0, 10);
}

export function UrgentCollectionForm({
  cohortCode,
  defaultUrgentDueBehavior,
  expectedMemberCount,
  paymentDestinationOptions,
}: {
  cohortCode: string;
  defaultUrgentDueBehavior: "today" | "tomorrow";
  expectedMemberCount: number;
  paymentDestinationOptions: PaymentDestinationSummary[];
}) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [paymentDestinationSource, setPaymentDestinationSource] = useState<PaymentDestinationSource>("cohort");
  const [reason, setReason] = useState("");
  const [amountBaht, setAmountBaht] = useState("");
  const [amountError, setAmountError] = useState("");
  const [dueDate, setDueDate] = useState(() => defaultDueDate(defaultUrgentDueBehavior === "tomorrow" ? 1 : 0));
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [creating, setCreating] = useState(false);
  const amountRef = useRef<HTMLInputElement>(null);
  const amountNumber = Number(amountBaht);
  const expectedAmountSatang = isValidPositiveAmountBaht(amountNumber)
    ? bahtToSatang(amountNumber)
    : null;
  const expectedTotalSatang = expectedAmountSatang == null
    ? null
    : expectedAmountSatang * expectedMemberCount;

  async function handlePreview(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!Number.isFinite(Number(amountBaht)) || Number(amountBaht) <= 0) {
      setAmountError(messages.preview);
      amountRef.current?.focus();
      return;
    }
    setAmountError("");
    const request = { title, reason, amountBaht, dueDate, paymentDestinationSource };
    setLoadingPreview(true);
    try {
      const res = await fetch(`/api/admin/${cohortCode}/collections/urgent/preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
      });
      const data = await res.json() as { error?: string };
      if (!res.ok) {
        const message = data.error ?? messages.message;
        if (/จำนวนเงิน|ยอดเงิน|เงินต่อคน/.test(message)) {
          setAmountError(message);
          amountRef.current?.focus();
        } else {
          toast.error(message);
        }
        return;
      }
      setPreview({ ...(data as PreviewResult), request });
      setConfirmOpen(true);
    } catch {
      toast.error(messages.errorToast);
    } finally {
      setLoadingPreview(false);
    }
  }

  async function handleConfirm() {
    if (!preview?.destinationHash || !preview.paymentDestination.ready || creating) return;
    setCreating(true);
    try {
      const res = await fetch(`/api/admin/${cohortCode}/collections/urgent`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...preview.request, destinationHash: preview.destinationHash }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? messages.errorToast2);
        if (data.code === "PAYMENT_DESTINATION_CHANGED" || data.code === "PAYMENT_DESTINATION_UNAVAILABLE") {
          setConfirmOpen(false);
          setPreview(null);
          router.refresh();
        }
        return;
      }
      toast.success(formatMessage(messages.successToast, { memberCount: `${data.memberCount}` }));
      setConfirmOpen(false);
      router.push(`/admin/${cohortCode}/collections/${data.collectionId}`);
    } catch {
      toast.error(messages.errorToast);
    } finally {
      setCreating(false);
    }
  }

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>{messages.create}</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handlePreview} className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="urgent-title">{messages.copy}</Label>
              <Input id="urgent-title" value={title} onChange={(e) => setTitle(e.target.value)} required />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="urgent-reason">{messages.reason}</Label>
              <Textarea id="urgent-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} required />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="urgent-amount">{messages.copy2}</Label>
              <Input
                id="urgent-amount"
                ref={amountRef}
                type="number"
                step="0.01"
                min="0.01"
                value={amountBaht}
                onChange={(e) => {
                  setAmountBaht(e.target.value);
                  setAmountError("");
                }}
                onInvalid={() => setAmountError(messages.preview)}
                aria-invalid={Boolean(amountError)}
                aria-describedby={amountError ? "urgent-amount-error" : undefined}
                required
              />
              <div
                aria-live="polite"
                data-expected-member-count={expectedMemberCount}
                data-expected-total-satang={expectedTotalSatang == null ? "" : expectedTotalSatang}
                className="grid grid-cols-2 gap-2 rounded-md bg-muted/50 px-3 py-2 text-caption text-subtle-foreground"
              >
                <span>{messages.copy3}<span className="font-medium text-foreground">{expectedMemberCount.toLocaleString("th-TH")}{messages.copy4}</span></span>
                <span className="text-right">
                  {expectedTotalSatang == null || !Number.isSafeInteger(expectedTotalSatang)
                    ? messages.text
                    : <>{messages.copy5}<MoneyAmount satang={expectedTotalSatang} className="font-medium text-foreground" /></>}
                </span>
              </div>
              {amountError && <p id="urgent-amount-error" role="alert" className="text-body-sm text-destructive">{amountError}</p>}
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="urgent-due-date">{messages.copy6}</Label>
              <DateInput
                id="urgent-due-date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                required
              />
            </div>
            <PaymentDestinationChoice
              name="urgent-payment-destination"
              value={paymentDestinationSource}
              onChange={setPaymentDestinationSource}
              choices={paymentDestinationOptions}
              disabled={loadingPreview}
            />
            <Button type="submit" disabled={creating || loadingPreview}>{messages.copy7}</Button>
          </form>
        </CardContent>
      </Card>

      <AlertDialog open={confirmOpen} onOpenChange={(next) => { if (!creating) setConfirmOpen(next); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{messages.confirm}</AlertDialogTitle>
            <AlertDialogDescription>{messages.copy8}</AlertDialogDescription>
          </AlertDialogHeader>
          {/*
            The email preview renders an admin-editable template of unbounded length, so
            this region scrolls on its own — otherwise a long body pushes the confirm/cancel
            footer past the bottom of the viewport and the dialog can't be completed.
          */}
          {preview && (
            <div className="flex max-h-[50vh] flex-col gap-3 overflow-y-auto text-sm">
              <div className="grid grid-cols-2 gap-2 rounded-lg border p-3">
                <span className="text-muted-foreground">{messages.copy9}</span>
                <span className="text-right font-medium">{preview.memberCount}{messages.copy4}</span>
                <span className="text-muted-foreground">{messages.copy10}</span>
                <span className="text-right font-medium">
                  <MoneyAmount satang={preview.totalAmountSatang} />
                </span>
                <span className="text-muted-foreground">{messages.copy6}</span>
                <span className="text-right font-medium">{formatAdminDateInputValue(preview.request.dueDate)}</span>
              </div>
              <div className="rounded-lg border p-3">
                <p className="mb-1 font-medium">{preview.paymentDestination.source === "system_default" ? destinationCopy.system : destinationCopy.cohort}</p>
                <PaymentDestinationDetails summary={preview.paymentDestination} />
              </div>
              <div className="flex flex-col gap-1 rounded-lg border bg-muted/30 p-3">
                <p className="font-medium">{messages.copy11}</p>
                <p className="font-semibold">{preview.emailPreview.subject}</p>
                <p className="whitespace-pre-wrap text-muted-foreground">{preview.emailPreview.body}</p>
              </div>
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={creating}>{messages.cancel}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleConfirm()} disabled={creating || !preview?.destinationHash || !preview.paymentDestination.ready}>{messages.confirm2}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
