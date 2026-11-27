"use client";

import { adminSettingsFormMessages as messages } from "@/i18n/messages/th/admin/admin";


import { useId, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ClockIcon, MailIcon, ZapIcon } from "lucide-react";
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
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { PromptPayQrPreview } from "@/components/admin/promptpay-qr-preview";
import {
  formatEmailTemplateError,
  OPTIONAL_PLACEHOLDERS,
  REQUIRED_PLACEHOLDERS,
  renderEmailTemplate,
  SAMPLE_PLACEHOLDER_VALUES,
  validateEmailTemplate,
} from "@/lib/email/template";
import { maskPromptPayId, normalizePromptPayId, validatePromptPayId } from "@/lib/validation/promptpay-id";
import { normalizePromptPayRecipientName } from "@/lib/validation/promptpay-recipient-name";
import {
  formatPaymentChannelsText,
  maskBankAccountNumber,
  normalizeBankAccountNumber,
  OTHER_BANK_OPTION,
  THAI_BANKS,
  validateBankAccountSettings,
} from "@/lib/validation/bank-account";
import { formatMessage } from "@/i18n/format-message";
import { isValidAmountBaht } from "@/lib/validation/amount";
import { DataPanel } from "@/components/admin-ui/data-panel";
import { StickyActionBar } from "@/components/admin-ui/sticky-action-bar";

export type SettingsFormValues = {
  promptPayId: string;
  promptPayRecipientName: string;
  bankName: string;
  bankAccountNumber: string;
  bankAccountName: string;
  emailTemplateSubject: string;
  emailTemplateBody: string;
  includeAdminsInCollections: boolean;
  adminSlipEmailsEnabled: boolean;
  sendCycleNoticesInstantly: boolean;
  defaultCycleSendTime: string;
  defaultUrgentDueBehavior: "today" | "tomorrow";
  treasuryOpeningBalanceBaht: number;
};

function isPresetBank(bankName: string): boolean {
  return THAI_BANKS.includes(bankName.trim());
}

export function SettingsForm({
  initial,
  cohortCode,
}: {
  initial: SettingsFormValues;
  cohortCode: string;
}) {
  const router = useRouter();
  const initialRecipientName = normalizePromptPayRecipientName(initial.promptPayRecipientName);
  const initialBankValidation = validateBankAccountSettings({
    bankName: initial.bankName,
    bankAccountNumber: initial.bankAccountNumber,
    bankAccountName: initial.bankAccountName,
  });
  const [values, setValues] = useState<SettingsFormValues>(initial);
  const [promptPayEnabled, setPromptPayEnabled] = useState<boolean>(
    () => Boolean(initial.promptPayId.trim())
  );
  const [bankTransferEnabled, setBankTransferEnabled] = useState<boolean>(
    () => Boolean(initial.bankName.trim() || initial.bankAccountNumber.trim() || initial.bankAccountName.trim())
  );
  const [isOtherBankSelected, setIsOtherBankSelected] = useState<boolean>(
    () => Boolean(initial.bankName.trim()) && !isPresetBank(initial.bankName)
  );
  const [savedValues, setSavedValues] = useState<SettingsFormValues>(() => ({
    ...initial,
    promptPayId: normalizePromptPayId(initial.promptPayId),
    promptPayRecipientName: initialRecipientName.valid
      ? initialRecipientName.value
      : initial.promptPayRecipientName,
    bankName: initialBankValidation.valid ? initialBankValidation.value.bankName : initial.bankName.trim(),
    bankAccountNumber: initialBankValidation.valid
      ? initialBankValidation.value.bankAccountNumber
      : normalizeBankAccountNumber(initial.bankAccountNumber),
    bankAccountName: initialBankValidation.valid
      ? initialBankValidation.value.bankAccountName
      : initial.bankAccountName.trim(),
  }));
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showSavedFeedback, setShowSavedFeedback] = useState(false);

  const promptPayResult = useMemo(() => validatePromptPayId(values.promptPayId), [values.promptPayId]);
  const recipientNameResult = normalizePromptPayRecipientName(values.promptPayRecipientName);
  const effectivePromptPayId = promptPayEnabled
    ? (promptPayResult.valid ? promptPayResult.value : values.promptPayId)
    : "";
  const effectiveRecipientName = promptPayEnabled
    ? (recipientNameResult.valid ? recipientNameResult.value : values.promptPayRecipientName)
    : "";
  const promptPaySectionValid = promptPayEnabled
    ? promptPayResult.valid && promptPayResult.value !== "" && recipientNameResult.valid
    : true;
  const comparablePromptPayId = effectivePromptPayId;
  const comparableRecipientName = effectiveRecipientName;

  const bankResult = useMemo(
    () =>
      validateBankAccountSettings({
        bankName: values.bankName,
        bankAccountNumber: values.bankAccountNumber,
        bankAccountName: values.bankAccountName,
      }),
    [values.bankName, values.bankAccountNumber, values.bankAccountName]
  );
  const effectiveBankResult = useMemo(
    () =>
      bankTransferEnabled
        ? bankResult
        : ({
            valid: true as const,
            configured: false,
            value: { bankName: "", bankAccountNumber: "", bankAccountName: "" },
          }),
    [bankTransferEnabled, bankResult]
  );
  const bankSectionValid = bankTransferEnabled ? bankResult.valid && bankResult.configured : true;
  const comparableBankName = effectiveBankResult.valid ? effectiveBankResult.value.bankName : values.bankName.trim();
  const comparableBankNumber = effectiveBankResult.valid
    ? effectiveBankResult.value.bankAccountNumber
    : normalizeBankAccountNumber(values.bankAccountNumber);
  const comparableBankAccountName = effectiveBankResult.valid
    ? effectiveBankResult.value.bankAccountName
    : values.bankAccountName.trim();
  const templateResult = useMemo(
    () => validateEmailTemplate(values.emailTemplateSubject, values.emailTemplateBody),
    [values.emailTemplateSubject, values.emailTemplateBody]
  );
  const previewValues = useMemo(() => {
    const livePromptPayId =
      promptPayEnabled && promptPayResult.valid && promptPayResult.value !== ""
        ? promptPayResult.value
        : "";
    const livePromptPayRecipientName =
      promptPayEnabled && recipientNameResult.valid ? recipientNameResult.value : "";
    const liveBank =
      bankTransferEnabled && effectiveBankResult.valid && effectiveBankResult.configured
        ? effectiveBankResult.value
        : { bankName: "", bankAccountNumber: "", bankAccountName: "" };

    return {
      ...SAMPLE_PLACEHOLDER_VALUES,
      promptPayId: livePromptPayId ? maskPromptPayId(livePromptPayId) : "-",
      bankName: liveBank.bankName || "-",
      bankAccountNumber: liveBank.bankAccountNumber ? maskBankAccountNumber(liveBank.bankAccountNumber) : "-",
      bankAccountName: liveBank.bankAccountName || "-",
      paymentChannels: formatPaymentChannelsText(
        {
          promptPayId: livePromptPayId,
          promptPayRecipientName: livePromptPayRecipientName,
          bankName: liveBank.bankName,
          bankAccountNumber: liveBank.bankAccountNumber,
          bankAccountName: liveBank.bankAccountName,
        },
        { mask: true }
      ),
    };
  }, [
    promptPayEnabled,
    promptPayResult,
    recipientNameResult,
    bankTransferEnabled,
    effectiveBankResult,
  ]);
  const preview = useMemo(
    () => renderEmailTemplate(values.emailTemplateSubject, values.emailTemplateBody, previewValues),
    [values.emailTemplateSubject, values.emailTemplateBody, previewValues]
  );

  const promptPayChanged = promptPaySectionValid && effectivePromptPayId !== savedValues.promptPayId;
  const bankAccountChanged =
    bankSectionValid &&
    effectiveBankResult.valid &&
    (effectiveBankResult.value.bankName !== savedValues.bankName ||
      effectiveBankResult.value.bankAccountNumber !== savedValues.bankAccountNumber ||
      effectiveBankResult.value.bankAccountName !== savedValues.bankAccountName);
  // The API validates the stored schedule even when notices are sent instantly. Keep the
  // invariant here too, while still letting an admin turn the switch off to repair a hidden
  // invalid value before saving.
  const sendTimeValid = /^([01]\d|2[0-3]):[0-5]\d$/.test(values.defaultCycleSendTime);
  const openingBalanceValid = isValidAmountBaht(values.treasuryOpeningBalanceBaht) && values.treasuryOpeningBalanceBaht >= 0;
  const canSave =
    promptPaySectionValid &&
    bankSectionValid &&
    templateResult.valid &&
    sendTimeValid &&
    openingBalanceValid;
  const hasChanges = (Object.keys(values) as (keyof SettingsFormValues)[]).some((key) => {
    if (key === "promptPayId") return comparablePromptPayId !== savedValues.promptPayId;
    if (key === "promptPayRecipientName") return comparableRecipientName !== savedValues.promptPayRecipientName;
    if (key === "bankName") return comparableBankName !== savedValues.bankName;
    if (key === "bankAccountNumber") return comparableBankNumber !== savedValues.bankAccountNumber;
    if (key === "bankAccountName") return comparableBankAccountName !== savedValues.bankAccountName;
    return values[key] !== savedValues[key];
  });

  function set<K extends keyof SettingsFormValues>(key: K, value: SettingsFormValues[K]) {
    setShowSavedFeedback(false);
    setValues((prev) => ({ ...prev, [key]: value }));
  }

  function resetChanges() {
    setShowSavedFeedback(false);
    setValues(savedValues);
    setPromptPayEnabled(Boolean(savedValues.promptPayId));
    setBankTransferEnabled(
      Boolean(savedValues.bankName || savedValues.bankAccountNumber || savedValues.bankAccountName)
    );
    setIsOtherBankSelected(Boolean(savedValues.bankName) && !isPresetBank(savedValues.bankName));
  }

  function handleBankSelectChange(selected: string) {
    setShowSavedFeedback(false);
    if (selected === OTHER_BANK_OPTION) {
      setIsOtherBankSelected(true);
      setValues((prev) => ({
        ...prev,
        bankName: isPresetBank(prev.bankName) ? "" : prev.bankName,
      }));
      return;
    }
    setIsOtherBankSelected(false);
    setValues((prev) => ({ ...prev, bankName: selected }));
  }

  function handlePromptPayToggleChange(enabled: boolean) {
    setShowSavedFeedback(false);
    setPromptPayEnabled(enabled);
  }

  function handleBankToggleChange(enabled: boolean) {
    setShowSavedFeedback(false);
    setBankTransferEnabled(enabled);
  }

  const bankSelectValue = isOtherBankSelected
    ? OTHER_BANK_OPTION
    : isPresetBank(values.bankName)
      ? values.bankName.trim()
      : "";

  async function submit() {
    setSaving(true);
    try {
      const payload: SettingsFormValues = {
        ...values,
        promptPayId: promptPayEnabled ? values.promptPayId : "",
        promptPayRecipientName: promptPayEnabled ? values.promptPayRecipientName : "",
        bankName: effectiveBankResult.valid ? effectiveBankResult.value.bankName : values.bankName,
        bankAccountNumber: effectiveBankResult.valid
          ? effectiveBankResult.value.bankAccountNumber
          : values.bankAccountNumber,
        bankAccountName: effectiveBankResult.valid
          ? effectiveBankResult.value.bankAccountName
          : values.bankAccountName,
      };
      const res = await fetch(`/api/admin/${cohortCode}/settings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        toast.error(data.error ?? messages.errorToast);
        return;
      }
      const saved: SettingsFormValues = {
        ...payload,
        promptPayId: promptPayEnabled ? normalizePromptPayId(payload.promptPayId) : "",
        promptPayRecipientName: promptPayEnabled && recipientNameResult.valid ? recipientNameResult.value : "",
        bankName: effectiveBankResult.valid ? effectiveBankResult.value.bankName : payload.bankName.trim(),
        bankAccountNumber: effectiveBankResult.valid
          ? effectiveBankResult.value.bankAccountNumber
          : normalizeBankAccountNumber(payload.bankAccountNumber),
        bankAccountName: effectiveBankResult.valid
          ? effectiveBankResult.value.bankAccountName
          : payload.bankAccountName.trim(),
      };
      setValues(saved);
      setSavedValues(saved);
      setPromptPayEnabled(Boolean(saved.promptPayId));
      setBankTransferEnabled(Boolean(saved.bankName || saved.bankAccountNumber || saved.bankAccountName));
      setIsOtherBankSelected(Boolean(saved.bankName) && !isPresetBank(saved.bankName));
      setShowSavedFeedback(true);
      window.setTimeout(() => setShowSavedFeedback(false), 5000);
      toast.success(messages.successToast);
      router.refresh();
    } catch {
      toast.error(messages.errorToast2);
    } finally {
      setSaving(false);
      setConfirmOpen(false);
    }
  }

  function handleSaveClick() {
    if (!canSave) {
      toast.error(messages.errorToast3);
      return;
    }
    if (promptPayChanged || bankAccountChanged) {
      setConfirmOpen(true);
      return;
    }
    void submit();
  }

  return (
    <div className="flex flex-col gap-4">
      <nav aria-label={messages.ariaLabel} className="flex flex-wrap gap-2 rounded-md border border-border bg-card p-3">
        <a href="#settings-promptpay" className={cn(buttonVariants({ variant: "outline", size: "sm" }), "min-h-11")}>{messages.promptPay}</a>
        <a href="#settings-email" className={cn(buttonVariants({ variant: "outline", size: "sm" }), "min-h-11")}>{messages.copy}</a>
        <a href="#settings-collections" className={cn(buttonVariants({ variant: "outline", size: "sm" }), "min-h-11")}>{messages.copy2}</a>
        <a href="#settings-treasury" className={cn(buttonVariants({ variant: "outline", size: "sm" }), "min-h-11")}>{messages.copy3}</a>
      </nav>

      <DataPanel id="settings-promptpay" className="scroll-mt-32 lg:scroll-mt-28" title={messages.promptPay} description={messages.description}>
        <div className="flex flex-col gap-4 p-4 sm:p-6">
          <div className="flex flex-col gap-3 rounded-md border border-border bg-card p-3 sm:p-4">
            <div className="flex items-center justify-between gap-4">
              <div className="flex flex-col gap-0.5">
                <span id="promptpay-toggle-label" className="text-body-sm font-medium">{messages.promptPayToggleLabel}</span>
                <span id="promptpay-toggle-description" className="text-body-sm text-subtle-foreground">{messages.promptPayToggleDescription}</span>
              </div>
              <Switch
                aria-labelledby="promptpay-toggle-label"
                aria-describedby="promptpay-toggle-description"
                checked={promptPayEnabled}
                onCheckedChange={handlePromptPayToggleChange}
              />
            </div>

            {promptPayEnabled && (
              <div className="flex flex-col gap-4 border-t border-border pt-4">
                <div className="flex flex-col gap-2">
                  <Label htmlFor="promptPayId">{messages.promptPayId}</Label>
                  <Input
                    id="promptPayId"
                    value={values.promptPayId}
                    onChange={(e) => set("promptPayId", e.target.value)}
                    placeholder={messages.placeholder}
                    aria-invalid={!promptPayResult.valid}
                  />
                  {!promptPayResult.valid ? (
                    <p className="text-body-sm text-destructive">{promptPayResult.error}</p>
                  ) : promptPayResult.value === "" ? (
                    <p className="text-body-sm text-subtle-foreground">{messages.promptPayEnabledEmptyHint}</p>
                  ) : (
                    <p className="text-body-sm text-subtle-foreground">{messages.copy5}{maskPromptPayId(promptPayResult.value)}</p>
                  )}
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="promptPayRecipientName">{messages.copy6}</Label>
                  <Input
                    id="promptPayRecipientName"
                    value={values.promptPayRecipientName}
                    maxLength={100}
                    onChange={(e) => set("promptPayRecipientName", e.target.value)}
                    aria-invalid={!recipientNameResult.valid}
                    aria-describedby="promptPayRecipientName-hint"
                  />
                  <p id="promptPayRecipientName-hint" className={recipientNameResult.valid ? "text-body-sm text-subtle-foreground" : "text-body-sm text-destructive"}>
                    {recipientNameResult.valid
                      ? messages.text
                      : recipientNameResult.error}
                  </p>
                </div>
                <PromptPayQrPreview
                  promptPayId={promptPayResult.valid ? promptPayResult.value : ""}
                  unsaved={promptPayChanged}
                />
              </div>
            )}
          </div>

          <div className="flex flex-col gap-3 rounded-md border border-border bg-card p-3 sm:p-4">
            <div className="flex items-center justify-between gap-4">
              <div className="flex flex-col gap-0.5">
                <span id="bank-transfer-toggle-label" className="text-body-sm font-medium">{messages.bankToggleLabel}</span>
                <span id="bank-transfer-toggle-description" className="text-body-sm text-subtle-foreground">{messages.bankToggleDescription}</span>
              </div>
              <Switch
                aria-labelledby="bank-transfer-toggle-label"
                aria-describedby="bank-transfer-toggle-description"
                checked={bankTransferEnabled}
                onCheckedChange={handleBankToggleChange}
              />
            </div>

            {bankTransferEnabled && (
              <div className="flex flex-col gap-4 border-t border-border pt-4">
                <div className="flex flex-col gap-2">
                  <Label htmlFor="bankNameSelect">{messages.bankNameLabel}</Label>
                  <select
                    id="bankNameSelect"
                    value={bankSelectValue}
                    onChange={(e) => handleBankSelectChange(e.target.value)}
                    aria-invalid={!bankResult.valid && Boolean(bankResult.fieldErrors.bankName)}
                    className="h-11 w-full rounded-md border border-input bg-background px-3 text-base shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring md:text-body-sm"
                  >
                    <option value="">{messages.bankSelectPlaceholder}</option>
                    {THAI_BANKS.map((bank) => (
                      <option key={bank} value={bank}>{bank}</option>
                    ))}
                    <option value={OTHER_BANK_OPTION}>{messages.bankOtherOption}</option>
                  </select>
                  {isOtherBankSelected && (
                    <div className="mt-1 flex flex-col gap-1.5">
                      <Label htmlFor="bankNameCustom">{messages.bankNameCustomLabel}</Label>
                      <Input
                        id="bankNameCustom"
                        value={values.bankName}
                        maxLength={100}
                        placeholder={messages.bankNameCustomPlaceholder}
                        onChange={(e) => set("bankName", e.target.value)}
                        aria-invalid={!bankResult.valid && Boolean(bankResult.fieldErrors.bankName)}
                      />
                    </div>
                  )}
                  {!bankResult.valid && bankResult.fieldErrors.bankName && (
                    <p className="text-body-sm text-destructive">{bankResult.fieldErrors.bankName}</p>
                  )}
                </div>

                <div className="flex flex-col gap-2">
                  <Label htmlFor="bankAccountNumber">{messages.bankAccountNumberLabel}</Label>
                  <Input
                    id="bankAccountNumber"
                    inputMode="numeric"
                    value={values.bankAccountNumber}
                    placeholder={messages.bankAccountNumberPlaceholder}
                    onChange={(e) => set("bankAccountNumber", e.target.value)}
                    aria-invalid={!bankResult.valid && Boolean(bankResult.fieldErrors.bankAccountNumber)}
                  />
                  {!bankResult.valid && bankResult.fieldErrors.bankAccountNumber ? (
                    <p className="text-body-sm text-destructive">{bankResult.fieldErrors.bankAccountNumber}</p>
                  ) : comparableBankNumber === "" ? null : (
                    <p className="text-body-sm text-subtle-foreground">{messages.copy5}{maskBankAccountNumber(comparableBankNumber)}</p>
                  )}
                </div>

                <div className="flex flex-col gap-2">
                  <Label htmlFor="bankAccountName">{messages.bankAccountNameLabel}</Label>
                  <Input
                    id="bankAccountName"
                    value={values.bankAccountName}
                    maxLength={100}
                    placeholder={messages.bankAccountNamePlaceholder}
                    onChange={(e) => set("bankAccountName", e.target.value)}
                    aria-invalid={!bankResult.valid && Boolean(bankResult.fieldErrors.bankAccountName)}
                  />
                  {!bankResult.valid && bankResult.fieldErrors.bankAccountName && (
                    <p className="text-body-sm text-destructive">{bankResult.fieldErrors.bankAccountName}</p>
                  )}
                </div>

                {bankResult.valid && !bankResult.configured && (
                  <p className="text-body-sm text-subtle-foreground">{messages.bankEnabledEmptyHint}</p>
                )}
              </div>
            )}
          </div>
        </div>
      </DataPanel>

      <DataPanel id="settings-email" className="scroll-mt-32 lg:scroll-mt-28" title={messages.copy}>
        <div className="flex flex-col gap-4 p-4 sm:p-6">
          <div className="flex flex-col gap-2">
            <Label htmlFor="emailTemplateSubject">{messages.copy7}</Label>
            <Input
              id="emailTemplateSubject"
              value={values.emailTemplateSubject}
              onChange={(e) => set("emailTemplateSubject", e.target.value)}
              aria-invalid={!templateResult.valid}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="emailTemplateBody">{messages.copy8}</Label>
            <Textarea
              id="emailTemplateBody"
              rows={10}
              value={values.emailTemplateBody}
              onChange={(e) => set("emailTemplateBody", e.target.value)}
              aria-invalid={!templateResult.valid}
            />
          </div>

          {!templateResult.valid && (
            <ul className="flex flex-col gap-1 text-body-sm text-destructive">
              {templateResult.errors.map((error) => (
                <li key={`${error.type}-${error.placeholder}`}>{formatEmailTemplateError(error)}</li>
              ))}
            </ul>
          )}

          <div className="flex flex-col gap-2">
            <p className="text-body-sm font-medium">{messages.copy9}</p>
            <div className="flex flex-wrap gap-1.5">
              {REQUIRED_PLACEHOLDERS.map((p) => (
                <Badge key={p} variant="default">{`{${p}}`}</Badge>
              ))}
              {OPTIONAL_PLACEHOLDERS.map((p) => (
                <Badge key={p} variant="outline">{`{${p}}`}</Badge>
              ))}
            </div>
            <p className="text-body-sm text-subtle-foreground">
              {"{creditApplied}"}{messages.copy10}{"{carriedDebt}"}{" "}{messages.copy11}</p>
          </div>

          <div className="overflow-hidden rounded-xl border border-border bg-muted/30">
            <div className="flex items-center justify-between gap-3 border-b border-border bg-card px-4 py-3">
              <div className="flex min-w-0 items-center gap-2">
                <MailIcon className="size-4 shrink-0 text-subtle-foreground" aria-hidden />
                <p className="truncate text-body-sm font-medium">{messages.copy12}</p>
              </div>
            </div>
            <div className="p-4 sm:p-6">
              <article className="mx-auto w-full max-w-2xl overflow-hidden rounded-lg border border-border border-t-4 border-t-primary bg-card">
                <header className="border-b border-border px-5 py-4">
                  <p className="text-body-sm font-semibold text-foreground">{messages.brand}<span className="font-normal text-subtle-foreground">{messages.copy13}</span></p>
                  <p className="mt-2 text-caption text-subtle-foreground">{messages.copy14}</p>
                  <p className="mt-4 text-caption text-subtle-foreground">{messages.copy7}</p>
                  <h3 className="mt-1 break-words font-heading text-h3 text-foreground">{preview.subject}</h3>
                </header>
                <div className="flex flex-col gap-4 p-5">
                  <div>
                    <p className="text-caption font-medium text-subtle-foreground">{messages.copy15}</p>
                    <p className="mt-1 font-heading text-body font-semibold text-foreground">{SAMPLE_PLACEHOLDER_VALUES.collectionTitle}</p>
                  </div>
                  <div className="flex flex-col gap-3 rounded-lg bg-muted/40 p-4 text-body-sm text-foreground">
                    {preview.body.split(/\n{2,}/).map((paragraph, index) => (
                      <p key={index} className="whitespace-pre-wrap break-words">{paragraph}</p>
                    ))}
                  </div>
                  <div className="rounded-md bg-primary-soft px-4 py-3 text-center text-body-sm font-semibold text-primary-soft-foreground">{messages.view}</div>
                </div>
                <footer className="border-t border-border px-5 py-3 text-center text-caption text-subtle-foreground">{messages.copy16}</footer>
              </article>
            </div>
          </div>
          <SettingToggle
            label={messages.label}
            checked={values.adminSlipEmailsEnabled}
            onChange={(v) => set("adminSlipEmailsEnabled", v)}
          />
        </div>
      </DataPanel>

      <DataPanel id="settings-collections" className="scroll-mt-32 lg:scroll-mt-28" title={messages.copy2} description={messages.description2}>
        <div className="flex flex-col gap-4 p-4 sm:p-6">
          <CycleNoticeTimingSetting
            instant={values.sendCycleNoticesInstantly}
            time={values.defaultCycleSendTime}
            onInstantChange={(v) => set("sendCycleNoticesInstantly", v)}
            onTimeChange={(v) => set("defaultCycleSendTime", v)}
          />

          <div className="flex flex-col gap-2">
            <Label htmlFor="defaultUrgentDueBehavior">{messages.copy17}</Label>
            <select
              id="defaultUrgentDueBehavior"
              value={values.defaultUrgentDueBehavior}
              onChange={(event) => set("defaultUrgentDueBehavior", event.target.value as SettingsFormValues["defaultUrgentDueBehavior"])}
              className="h-11 w-full rounded-md border border-input bg-background px-3 text-base shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring md:text-body-sm"
            >
              <option value="today">{messages.copy18}</option>
              <option value="tomorrow">{messages.copy19}</option>
            </select>
            <p className="text-caption text-subtle-foreground">{messages.copy20}</p>
          </div>

          <SettingToggle
            label={messages.label2}
            description={messages.description3}
            checked={values.includeAdminsInCollections}
            onChange={(v) => set("includeAdminsInCollections", v)}
          />
        </div>
      </DataPanel>

      <DataPanel id="settings-treasury" className="scroll-mt-32 lg:scroll-mt-28" title={messages.copy3}>
        <div className="flex flex-col gap-4 p-4 sm:p-6">
          <div className="flex flex-col gap-2">
            <Label htmlFor="treasuryOpeningBalanceBaht">{messages.copy21}</Label>
            <Input
              id="treasuryOpeningBalanceBaht"
              type="number"
              min="0"
              step="0.01"
              inputMode="decimal"
              value={values.treasuryOpeningBalanceBaht}
              onChange={(e) => set("treasuryOpeningBalanceBaht", Number(e.target.value))}
              className="font-money"
              aria-invalid={!openingBalanceValid}
            />
            {!openingBalanceValid && (
              <p className="text-body-sm text-destructive">{messages.copy22}</p>
            )}
            <p className="text-caption text-subtle-foreground">{messages.copy23}</p>
          </div>
        </div>
      </DataPanel>

      <StickyActionBar open={hasChanges || showSavedFeedback} anchor="bottom" label={messages.label3}>
        <span role="status" aria-live="polite" className="min-w-0 flex-1 px-1 text-body-sm text-foreground">
          {hasChanges ? messages.text2 : messages.save}
        </span>
        {hasChanges && (
          <>
            <Button type="button" variant="ghost" onClick={resetChanges} disabled={saving}>{messages.copy24}</Button>
            <Button type="button" onClick={handleSaveClick} disabled={saving || !canSave}>{messages.save2}</Button>
          </>
        )}
      </StickyActionBar>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {promptPayChanged && bankAccountChanged
                ? messages.confirmBoth
                : bankAccountChanged
                  ? messages.confirmBank
                  : messages.confirm}
            </AlertDialogTitle>
            <AlertDialogDescription>
              <span className="flex flex-col gap-2">
                {promptPayChanged && (
                  <span>
                    {promptPayEnabled && promptPayResult.valid && promptPayResult.value !== ""
                      ? `${messages.copy25}${maskPromptPayId(promptPayResult.value)}`
                      : messages.confirmPromptPayCleared}
                  </span>
                )}
                {bankAccountChanged && effectiveBankResult.valid && (
                  <span>
                    {effectiveBankResult.configured
                      ? formatMessage(messages.confirmBankPreview, {
                          bankName: effectiveBankResult.value.bankName,
                          accountNumber: maskBankAccountNumber(effectiveBankResult.value.bankAccountNumber),
                          accountName: effectiveBankResult.value.bankAccountName,
                        })
                      : messages.confirmBankCleared}
                  </span>
                )}
              </span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{messages.cancel}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void submit()} disabled={saving}>{messages.confirm2}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/**
 * When a recurring collection's emails go out.
 *
 * Shaped like the SettingToggle rows it sits among — same bordered row, same switch on the
 * right — so it reads as one more on/off decision rather than a different kind of control.
 * The time field only exists while it is relevant: an admin sending instantly should not
 * have to look at, or wonder about, a time they are not using.
 *
 * The line under the field is the point of the whole component. "ส่งเวลา 08:00" leaves the
 * real question unanswered — what happens when the cycle itself runs after 08:00 — and an
 * admin can only find out by waiting a day to see. Saying it outright costs one sentence.
 */
function CycleNoticeTimingSetting({
  instant,
  time,
  onInstantChange,
  onTimeChange,
}: {
  instant: boolean;
  time: string;
  onInstantChange: (value: boolean) => void;
  onTimeChange: (value: string) => void;
}) {
  const validTime = /^([01]\d|2[0-3]):[0-5]\d$/.test(time);

  return (
    <div className="flex flex-col gap-3 rounded-md border border-border bg-card p-3">
      <div className="flex items-center justify-between gap-4">
        <div className="flex flex-col gap-0.5">
          {/* A <Label htmlFor> would name the wrong element: Base UI's Switch puts `id` on an
              aria-hidden proxy input, not on the role="switch" button. aria-labelledby names
              the button itself — the same reason SettingToggle uses plain spans. */}
          <span id="cycle-send-timing-label" className="text-body-sm font-medium">{messages.submit}</span>
          <span id="cycle-send-timing-description" className="text-body-sm text-subtle-foreground">{messages.copy26}</span>
        </div>
        <Switch
          aria-labelledby="cycle-send-timing-label"
          aria-describedby="cycle-send-timing-description"
          checked={instant}
          onCheckedChange={onInstantChange}
        />
      </div>

      {instant ? (
        <p className="flex items-start gap-2 text-body-sm text-subtle-foreground">
          <ZapIcon className="mt-0.5 size-4 shrink-0" aria-hidden />{messages.copy27}</p>
      ) : (
        <div className="flex flex-col gap-2 border-t border-border pt-3">
          <Label htmlFor="defaultCycleSendTime">{messages.copy28}</Label>
          <Input
            id="defaultCycleSendTime"
            type="time"
            // Wide enough for a 12-hour rendering ("08:00 AM" + the picker icon). The widget
            // follows the *browser's* locale, not the stored 24-hour value, so a w-32 that
            // fits a Thai browser clips on an en-US one.
            className="w-40"
            value={time}
            onChange={(e) => onTimeChange(e.target.value)}
            aria-invalid={!validTime}
          />
          {validTime ? (
            <p className="flex items-start gap-2 text-body-sm text-subtle-foreground">
              <ClockIcon className="mt-0.5 size-4 shrink-0" aria-hidden />{messages.copy29}{time}{messages.copy30}{time}{messages.copy31}</p>
          ) : (
            <p className="text-body-sm text-destructive">{messages.please}</p>
          )}
        </div>
      )}
    </div>
  );
}

function SettingToggle({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  const id = useId();
  const labelId = `${id}-label`;
  const descriptionId = `${id}-description`;

  return (
    <div className="flex items-center justify-between gap-4 rounded-md border border-border bg-card p-3">
      <div className="flex flex-col gap-0.5">
        <span id={labelId} className="text-body-sm font-medium">{label}</span>
        {description && <span id={descriptionId} className="text-body-sm text-subtle-foreground">{description}</span>}
      </div>
      <Switch
        aria-labelledby={labelId}
        aria-describedby={description ? descriptionId : undefined}
        checked={checked}
        onCheckedChange={onChange}
      />
    </div>
  );
}
