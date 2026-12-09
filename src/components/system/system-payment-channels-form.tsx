"use client";

import { useState, type FormEvent } from "react";
import { PaymentDestinationDetails } from "@/components/admin/payment-destination-choice";
import { PaymentChannelLogo } from "@/components/ui/payment-channel-logo";
import { PromptPayQrPreview } from "@/components/admin/promptpay-qr-preview";
import { BankSelect } from "@/components/admin/bank-select";
import { getThaiBankCode, OTHER_BANK_OPTION } from "@/lib/validation/bank-account";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { paymentDestinationUi as copy } from "@/i18n/messages/th/admin/payment-destination";
import { normalizeIssuanceDestination } from "@/lib/payment-destination/resolve";
import type { CentralPaymentChannels } from "@/lib/payment-destination/server";
import { validatePromptPayId } from "@/lib/validation/promptpay-id";

const endpoint = "/api/admin/system/settings/payment-channels";

export function SystemPaymentChannelsForm({ initial }: { initial: CentralPaymentChannels }) {
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState(initial);
  const [otherBank, setOtherBank] = useState(Boolean(initial.bankName) && !getThaiBankCode(initial.bankName));
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const { summary } = normalizeIssuanceDestination(draft, "system_default");
  const bothDisabled = !draft.promptPayEnabled && !draft.bankTransferEnabled;
  const validPromptPay = validatePromptPayId(draft.promptPayId);
  const dirty = Object.keys(saved).some((key) => draft[key as keyof CentralPaymentChannels] !== saved[key as keyof CentralPaymentChannels]);

  function set<K extends keyof CentralPaymentChannels>(key: K, value: CentralPaymentChannels[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
    setStatus("");
    if (!stale) setError("");
  }

  function preview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!summary.ready && !bothDisabled) {
      setError(summary.blockReason ?? copy.failed);
      return;
    }
    setOpen(true);
  }

  async function loadOrSave(save: boolean) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(endpoint, save ? {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      } : { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) {
        setOpen(false);
        if (response.status === 409) setStale(true);
        setError(response.status === 409 ? copy.conflict : data.error ?? copy.failed);
        return;
      }
      setSaved(data);
      setDraft(data);
      setOtherBank(Boolean(data.bankName) && !getThaiBankCode(data.bankName));
      setStale(false);
      setOpen(false);
      setStatus(save ? copy.saved : "");
    } catch {
      setOpen(false);
      setError(copy.failed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle id="payment-channels-heading">{copy.system}</CardTitle>
        <CardDescription>{copy.settingsDescription}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={preview} className="flex flex-col gap-5">
          <fieldset className="grid min-w-0 gap-3 rounded-lg border p-4" disabled={busy}>
            <legend className="px-1 font-medium">
              <span className="inline-flex items-center gap-2"><PaymentChannelLogo kind="promptpay" />{copy.promptPay}</span>
            </legend>
            <div className="flex items-center gap-3">
              <Switch id="central-promptpay-enabled" checked={draft.promptPayEnabled} onCheckedChange={(checked) => set("promptPayEnabled", checked)} />
              <Label htmlFor="central-promptpay-enabled">{copy.enablePromptPay}</Label>
            </div>
            {draft.promptPayEnabled && <>
              <Label htmlFor="central-promptpay-id">{copy.promptPayId}</Label>
              <Input id="central-promptpay-id" inputMode="numeric" value={draft.promptPayId} onChange={(event) => set("promptPayId", event.target.value)} required />
              <Label htmlFor="central-promptpay-recipient">{copy.promptPayRecipient}</Label>
              <Input id="central-promptpay-recipient" value={draft.promptPayRecipientName} onChange={(event) => set("promptPayRecipientName", event.target.value)} maxLength={100} required />
              {validPromptPay.valid && validPromptPay.value && (
                <PromptPayQrPreview promptPayId={validPromptPay.value} unsaved={draft.promptPayId !== saved.promptPayId} />
              )}
            </>}
          </fieldset>

          <fieldset className="grid min-w-0 gap-3 rounded-lg border p-4" disabled={busy}>
            <legend className="px-1 font-medium">{copy.bank}</legend>
            <div className="flex items-center gap-3">
              <Switch id="central-bank-enabled" checked={draft.bankTransferEnabled} onCheckedChange={(checked) => set("bankTransferEnabled", checked)} />
              <Label htmlFor="central-bank-enabled">{copy.enableBank}</Label>
            </div>
            {draft.bankTransferEnabled && <>
              <Label id="central-bank-label" htmlFor="central-bank-select">{copy.bankName}</Label>
              <BankSelect
                id="central-bank-select"
                labelledBy="central-bank-label"
                value={otherBank ? OTHER_BANK_OPTION : draft.bankName}
                onValueChange={(value) => {
                  setOtherBank(value === OTHER_BANK_OPTION);
                  set("bankName", value === OTHER_BANK_OPTION ? "" : value);
                }}
                invalid={false}
              />
              {otherBank && <Input aria-label={copy.bankName} value={draft.bankName} onChange={(event) => set("bankName", event.target.value)} maxLength={100} required />}
              <Label htmlFor="central-bank-number">{copy.bankNumber}</Label>
              <Input id="central-bank-number" inputMode="numeric" value={draft.bankAccountNumber} onChange={(event) => set("bankAccountNumber", event.target.value)} required />
              <Label htmlFor="central-bank-recipient">{copy.bankRecipient}</Label>
              <Input id="central-bank-recipient" value={draft.bankAccountName} onChange={(event) => set("bankAccountName", event.target.value)} maxLength={100} required />
            </>}
          </fieldset>

          {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
          {status && <p role="status" className="text-body-sm">{status}</p>}
          {stale ? <Button type="button" variant="outline" className="self-start" disabled={busy} onClick={() => void loadOrSave(false)}>{copy.reload}</Button>
            : <Button type="submit" className="self-start" disabled={busy || !dirty}>{copy.edit}</Button>}
        </form>
      </CardContent>
      <AlertDialog open={open} onOpenChange={(next) => { if (!busy) setOpen(next); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{copy.confirm}</AlertDialogTitle>
            <AlertDialogDescription>{copy.confirmDescription}</AlertDialogDescription>
          </AlertDialogHeader>
          {bothDisabled ? <p className="text-body-sm">{copy.disabled}</p> : <PaymentDestinationDetails summary={summary} />}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{copy.back}</AlertDialogCancel>
            <AlertDialogAction disabled={busy} onClick={() => void loadOrSave(true)}>{copy.save}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
