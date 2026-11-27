"use client";

import { memberPromptpayActionsMessages as messages } from "@/i18n/messages/th/member/member";
import { formatMessage } from "@/i18n/format-message";


import { useState } from "react";
import { toast } from "sonner";
import { ArrowDownIcon, ClipboardIcon, DownloadIcon, QrCodeIcon } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { MoneyAmount } from "@/components/ui/money-amount";
import { formatBaht } from "@/lib/validation/amount";

export function PromptPayActions({
  promptPayId,
  promptPayRecipientName,
  amountSatang,
  qrDataUrl,
}: {
  promptPayId: string | null;
  promptPayRecipientName?: string | null;
  amountSatang: number;
  qrDataUrl: string | null;
}) {
  const [announcement, setAnnouncement] = useState("");
  const [transferDetailsOpen, setTransferDetailsOpen] = useState(true);
  const amount = formatBaht(amountSatang).replaceAll(",", "");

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

  return (
    <div className="flex flex-col gap-3">
      {transferDetailsOpen ? (
        <>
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
                <AlertDescription>
                  {promptPayId
                    ? messages.unable
                    : messages.text}
                </AlertDescription>
              </Alert>
            )}
            <div role="group" aria-label={messages.ariaLabel} className="flex min-w-0 flex-col gap-3">
              <p className="flex flex-wrap items-baseline gap-x-2 text-body-sm font-medium text-foreground">
                <span>{messages.copy}</span>
                <MoneyAmount satang={amountSatang} className="text-h2" />
              </p>
              {promptPayId && (
                <>
                  {promptPayRecipientName?.trim() && (
                    <div className="flex flex-col gap-1 text-body-sm">
                      <p className="text-foreground">{messages.copy2}<span className="font-medium">{promptPayRecipientName.trim()}</span>
                      </p>
                      <p className="text-caption text-subtle-foreground">{messages.copy3}</p>
                    </div>
                  )}
                  <p className="flex flex-wrap items-center gap-1.5 text-body-sm text-subtle-foreground">
                    <QrCodeIcon className="size-4" aria-hidden />{messages.promptPayLabel}<span className="font-money text-foreground">{promptPayId}</span>
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="lg"
                      className="w-full min-w-0 gap-1.5 px-2 text-caption"
                      onClick={() => copyValue(promptPayId, messages.onClick)}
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
                        className={buttonVariants({ variant: "outline", size: "lg", className: "w-full min-w-0 gap-1.5 px-2 text-caption" })}
                      >
                        <DownloadIcon className="size-4 shrink-0" aria-hidden />
                        <span>{messages.save}</span>
                        <span className="sr-only">{messages.promptPay}</span>
                      </a>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
          <a
            href="#slip-upload-step"
            onClick={() => setTransferDetailsOpen(false)}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-border px-4 text-body-sm font-medium text-foreground outline-none transition-colors hover:bg-secondary focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring"
          >
            <ArrowDownIcon className="size-4" aria-hidden />{messages.copy7}</a>
        </>
      ) : (
        <Button type="button" variant="outline" size="lg" className="w-full" onClick={() => setTransferDetailsOpen(true)}>{messages.copy8}{qrDataUrl ? messages.text2 : messages.ariaLabel}
        </Button>
      )}
      <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}
