"use client";

import { memberPromptpayActionsMessages as messages } from "@/i18n/messages/th/member/member";
import { formatMessage } from "@/i18n/format-message";

import { useState } from "react";
import { toast } from "sonner";
import { ArrowDownIcon, ClipboardIcon, DownloadIcon } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { PaymentChannelLogo } from "@/components/ui/payment-channel-logo";
import { MoneyAmount } from "@/components/ui/money-amount";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatBaht } from "@/lib/validation/amount";
import {
  formatBankAccountNumber,
  hasConfiguredBankAccount,
  normalizeBankAccountNumber,
} from "@/lib/validation/bank-account";

export function PromptPayActions({
  promptPayId,
  promptPayRecipientName,
  bankName,
  bankAccountNumber,
  bankAccountName,
  amountSatang,
  qrDataUrl,
}: {
  promptPayId: string | null;
  promptPayRecipientName?: string | null;
  bankName?: string | null;
  bankAccountNumber?: string | null;
  bankAccountName?: string | null;
  amountSatang: number;
  qrDataUrl: string | null;
}) {
  const [announcement, setAnnouncement] = useState("");
  const [transferDetailsOpen, setTransferDetailsOpen] = useState(true);
  const amount = formatBaht(amountSatang).replaceAll(",", "");

  const trimmedPromptPayId = promptPayId?.trim() ?? "";
  const hasPromptPay = Boolean(trimmedPromptPayId);
  const hasBank = hasConfiguredBankAccount({
    bankName,
    bankAccountNumber,
    bankAccountName,
  });

  async function copyValue(value: string, label: string) {
    setAnnouncement("");
    try {
      await navigator.clipboard.writeText(value);
      const message = formatMessage(messages.message, { label: `${label}` });
      setAnnouncement(message);
      toast.success(message);
    } catch {
      const message = messages.message2;
      setAnnouncement(message);
      toast.error(message);
    }
  }

  const promptPayPanel = (
    <div className="grid min-w-0 gap-4 sm:grid-cols-[minmax(12rem,0.85fr)_minmax(0,1.15fr)] sm:items-center">
      {qrDataUrl ? (
        <div className="flex justify-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={qrDataUrl}
            alt={messages.alt}
            className="size-48 rounded-md border border-border bg-white p-3 shadow-sm sm:size-56"
          />
        </div>
      ) : (
        <Alert>
          <AlertDescription>{messages.unable}</AlertDescription>
        </Alert>
      )}
      <div role="group" aria-label={messages.ariaLabel} className="flex min-w-0 flex-col gap-3">
        <p className="flex flex-wrap items-baseline gap-x-2 text-body-sm font-medium text-foreground">
          <span>{messages.copy}</span>
          <MoneyAmount satang={amountSatang} className="text-h2" />
        </p>
        {promptPayRecipientName?.trim() && (
          <div className="flex flex-col gap-1 text-body-sm">
            <p className="text-foreground">
              {messages.copy2}
              <span className="font-medium">{promptPayRecipientName.trim()}</span>
            </p>
            <p className="text-caption text-subtle-foreground">{messages.copy3}</p>
          </div>
        )}
        <p className="flex flex-wrap items-center gap-1.5 text-body-sm text-subtle-foreground">
          <PaymentChannelLogo kind="promptpay" />
          {messages.promptPayLabel}
          <span className="font-money text-foreground">{trimmedPromptPayId}</span>
        </p>
        <div className="grid grid-cols-3 gap-2">
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="w-full min-w-0 gap-1.5 px-2 text-caption"
            onClick={() => copyValue(trimmedPromptPayId, messages.onClick)}
          >
            <ClipboardIcon className="size-4 shrink-0" aria-hidden />
            <span>{messages.copy4}</span>
            <span className="sr-only">{messages.promptPay}</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="w-full min-w-0 gap-1.5 px-2 text-caption"
            onClick={() => copyValue(amount, messages.amount)}
          >
            <ClipboardIcon className="size-4 shrink-0" aria-hidden />
            <span>{messages.copy5}</span>
            <span className="sr-only">{messages.copy6}</span>
          </Button>
          {qrDataUrl && (
            <a
              href={qrDataUrl}
              download="promptpay-qr.png"
              className={buttonVariants({
                variant: "outline",
                size: "lg",
                className: "w-full min-w-0 gap-1.5 px-2 text-caption",
              })}
            >
              <DownloadIcon className="size-4 shrink-0" aria-hidden />
              <span>{messages.save}</span>
              <span className="sr-only">{messages.promptPay}</span>
            </a>
          )}
        </div>
      </div>
    </div>
  );

  const normalizedBankAccountNumber = normalizeBankAccountNumber(bankAccountNumber ?? "");
  const formattedBankAccountNumber = formatBankAccountNumber(normalizedBankAccountNumber);
  const trimmedBankName = bankName?.trim() ?? "";
  const trimmedBankAccountName = bankAccountName?.trim() ?? "";

  const bankPanel = (
    <div
      role="group"
      aria-label={messages.ariaLabelBank}
      className="flex min-w-0 flex-col gap-3 rounded-lg border border-border bg-muted/20 p-4"
    >
      <p className="flex flex-wrap items-baseline gap-x-2 text-body-sm font-medium text-foreground">
        <span>{messages.copy}</span>
        <MoneyAmount satang={amountSatang} className="text-h2" />
      </p>
      <dl className="flex flex-col gap-2 text-body-sm">
        <div className="flex flex-wrap items-center gap-1.5">
          <dt className="inline-flex items-center gap-1.5 text-subtle-foreground">
            {messages.bankNameLabel}
          </dt>
          <dd className="flex min-w-0 items-center gap-1.5 font-medium text-foreground">
            <PaymentChannelLogo kind="bank_transfer" bankName={trimmedBankName} />
            <span className="min-w-0 wrap-anywhere">{trimmedBankName}</span>
          </dd>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <dt className="text-subtle-foreground">{messages.bankAccountNumberLabel}</dt>
          <dd className="font-money text-body font-semibold text-foreground">{formattedBankAccountNumber}</dd>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <dt className="text-subtle-foreground">{messages.bankAccountNameLabel}</dt>
          <dd className="min-w-0 wrap-anywhere font-medium text-foreground">{trimmedBankAccountName}</dd>
        </div>
      </dl>
      <p className="-mt-2 text-caption text-subtle-foreground">{messages.copy3}</p>
      <div className="grid grid-cols-2 gap-2">
        <Button
          type="button"
          variant="outline"
          size="lg"
          className="w-full min-w-0 gap-1.5 px-2 text-caption"
          onClick={() => copyValue(normalizedBankAccountNumber, messages.copyBankAccountLabel)}
        >
          <ClipboardIcon className="size-4 shrink-0" aria-hidden />
          <span>{messages.copyBankAccountButton}</span>
          <span className="sr-only">{messages.copyBankAccountSrOnly}</span>
        </Button>
        <Button
          type="button"
          variant="outline"
          size="lg"
          className="w-full min-w-0 gap-1.5 px-2 text-caption"
          onClick={() => copyValue(amount, messages.amount)}
        >
          <ClipboardIcon className="size-4 shrink-0" aria-hidden />
          <span>{messages.copy5}</span>
          <span className="sr-only">{messages.copy6}</span>
        </Button>
      </div>
    </div>
  );

  const toggleButtonLabel = !hasPromptPay && hasBank
    ? `${messages.copy8}${messages.textBankToggle}`
    : `${messages.copy8}${qrDataUrl ? messages.text2 : messages.ariaLabel}`;

  return (
    <div className="flex flex-col gap-3">
      {transferDetailsOpen ? (
        <>
          {!hasPromptPay && !hasBank && (
            <Alert>
              <AlertDescription>{messages.text}</AlertDescription>
            </Alert>
          )}

          {hasPromptPay && !hasBank && promptPayPanel}

          {!hasPromptPay && hasBank && bankPanel}

          {hasPromptPay && hasBank && (
            <Tabs defaultValue="promptpay" className="w-full">
              <TabsList aria-label={messages.tabListAriaLabel} className="grid w-full grid-cols-2">
                <TabsTrigger value="promptpay" className="min-w-0">
                  <PaymentChannelLogo kind="promptpay" />
                  <span className="truncate">{messages.tabPromptPay}</span>
                </TabsTrigger>
                <TabsTrigger value="bank" className="min-w-0">
                  <PaymentChannelLogo kind="bank_transfer" bankName={trimmedBankName} />
                  <span className="truncate">{messages.tabBank}</span>
                </TabsTrigger>
              </TabsList>
              <TabsContent value="promptpay" className="pt-2">
                {promptPayPanel}
              </TabsContent>
              <TabsContent value="bank" className="pt-2">
                {bankPanel}
              </TabsContent>
            </Tabs>
          )}

          <a
            href="#slip-upload-step"
            onClick={() => setTransferDetailsOpen(false)}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-border px-4 text-body-sm font-medium text-foreground outline-none transition-colors hover:bg-secondary focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring"
          >
            <ArrowDownIcon className="size-4" aria-hidden />
            {messages.copy7}
          </a>
        </>
      ) : (
        <Button
          type="button"
          variant="outline"
          size="lg"
          className="w-full"
          onClick={() => setTransferDetailsOpen(true)}
        >
          {toggleButtonLabel}
        </Button>
      )}
      <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}
