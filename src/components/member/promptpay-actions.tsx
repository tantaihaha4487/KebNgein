"use client";

import { memberPromptpayActionsMessages as messages } from "@/i18n/messages/th/member/member";
import { formatMessage } from "@/i18n/format-message";

import { useCallback, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ClipboardIcon, DownloadIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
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
import { formatPromptPayIdForDisplay } from "@/lib/validation/promptpay-id";
import { cn } from "@/lib/utils";

const QR_FILE_NAME = "promptpay-qr.png";
// These in-app browsers cannot download, so saving is handed to the phone's own browser.
const IN_APP_BROWSER = /Line\/|FBAN|FBAV|Instagram/i;

// Returning to the page checks at once; this covers someone scanning it from another phone.
const QR_CHECK_INTERVAL_MS = 30_000;

export function PromptPayActions({
  promptPayId,
  promptPayRecipientName,
  bankName,
  bankAccountNumber,
  bankAccountName,
  amountSatang,
  qrPath,
  collapsed = false,
  onExpand,
}: {
  promptPayId: string | null;
  promptPayRecipientName?: string | null;
  bankName?: string | null;
  bankAccountNumber?: string | null;
  bankAccountName?: string | null;
  amountSatang: number;
  /**
   * Real image URL: in-app browsers cannot long-press or download a `data:` image. It is pinned to
   * the amount and destination shown here, and refused once the bill changes.
   */
  qrPath: string | null;
  /** Below lg only: fold the transfer details to one line once a slip is attached. */
  collapsed?: boolean;
  onExpand?: () => void;
}) {
  const [announcement, setAnnouncement] = useState("");
  const [saveHelpOpen, setSaveHelpOpen] = useState(false);
  const router = useRouter();
  const [reloading, startReload] = useTransition();
  const [staleQrPath, setStaleQrPath] = useState<string | null>(null);
  // Reloading brings a new path, which clears this by itself.
  const stale = qrPath !== null && staleQrPath === qrPath;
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

  /** The image for what this page shows, or null once the bill no longer matches it. */
  const loadQr = useCallback(async (): Promise<Blob | null> => {
    if (!qrPath) return null;
    const response = await fetch(qrPath, { cache: "no-store" });
    if (response.status === 404 || response.status === 409) {
      setStaleQrPath(qrPath);
      return null;
    }
    if (!response.ok) throw new Error(`QR image: ${response.status}`);
    return response.blob();
  }, [qrPath]);

  useEffect(() => {
    if (!qrPath || stale) return;
    const check = () => {
      // Offline or a server hiccup says nothing about the bill; the next check decides.
      if (document.visibilityState === "visible") loadQr().catch(() => {});
    };
    check();
    const timer = setInterval(check, QR_CHECK_INTERVAL_MS);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [qrPath, stale, loadQr]);

  async function saveQrImage() {
    if (!qrPath) return;
    let image: Blob | null;
    try {
      image = await loadQr();
    } catch {
      toast.error(messages.saveFailed);
      return;
    }
    if (!image) return;
    const ua = navigator.userAgent;
    const isIos = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    const inApp = IN_APP_BROWSER.test(ua);

    // iOS puts downloads in Files, where bank apps don't look: only the share sheet reaches Photos.
    if (isIos) {
      const file = new File([image], QR_FILE_NAME, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file] });
          return;
        } catch (error) {
          if (error instanceof DOMException && error.name === "AbortError") return;
        }
      }
    }

    // iOS opens the image itself (long-press saves it to Photos); everything else downloads it.
    const path = isIos ? qrPath : `${qrPath}&dl=1`;
    if (!isIos && !inApp) {
      window.location.assign(path);
      return;
    }

    setSaveHelpOpen(true);
    if (/Line\//i.test(ua)) {
      window.location.assign(`${path}&openExternalBrowser=1`);
    } else if (inApp && !isIos) {
      window.location.assign(`intent://${window.location.host}${path}#Intent;scheme=https;action=android.intent.action.VIEW;end`);
    }
  }

  const promptPayPanel = (
    <div className="grid min-w-0 gap-4 sm:grid-cols-[minmax(12rem,0.85fr)_minmax(0,1.15fr)] sm:items-center">
      {qrPath ? (
        <div className="flex flex-col items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={qrPath}
            alt={messages.alt}
            className="size-48 rounded-md border border-border bg-white p-3 shadow-sm sm:size-56"
          />
          <Button
            type="button"
            size="lg"
            onClick={saveQrImage}
            className="w-full lg:border-input lg:bg-card lg:text-foreground lg:hover:border-primary lg:hover:bg-secondary"
          >
            <DownloadIcon className="size-4 shrink-0" aria-hidden />
            {messages.save}
            <span className="sr-only">{messages.promptPay}</span>
          </Button>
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
              <span className="text-h4 font-semibold wrap-anywhere">{promptPayRecipientName.trim()}</span>
            </p>
            <p className="text-caption text-subtle-foreground">{messages.copy3}</p>
          </div>
        )}
        <p className="flex flex-wrap items-center gap-1.5 text-body-sm text-subtle-foreground">
          <PaymentChannelLogo kind="promptpay" />
          {messages.promptPayLabel}
          <span className="font-money text-foreground">{formatPromptPayIdForDisplay(trimmedPromptPayId)}</span>
        </p>
        <div className="grid grid-cols-2 gap-2">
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

  const recipient = (hasPromptPay ? promptPayRecipientName?.trim() : "") || trimmedBankAccountName;

  if (stale) {
    return (
      <Alert variant="destructive">
        <AlertDescription className="flex flex-col items-start gap-3">
          {messages.stale}
          <Button type="button" size="lg" disabled={reloading} onClick={() => startReload(() => router.refresh())}>
            {messages.reload}
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {collapsed && (
        <button
          type="button"
          onClick={onExpand}
          aria-expanded={false}
          className="flex min-h-11 w-full flex-wrap items-center justify-between gap-x-3 rounded-md border border-border bg-secondary/40 px-3 py-2 text-left text-body-sm outline-none transition-colors hover:bg-secondary focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring lg:hidden"
        >
          <span className="min-w-0 wrap-anywhere">
            {recipient && <>{formatMessage(messages.collapsedRecipient, { name: recipient })} · </>}
            <MoneyAmount satang={amountSatang} className="font-semibold" />
          </span>
          <span className="font-medium text-accent">{hasPromptPay ? messages.showQr : messages.showAccount}</span>
        </button>
      )}
      <div className={cn("flex flex-col gap-3", collapsed && "hidden lg:flex")}>
        {!hasPromptPay && !hasBank && (
          <Alert>
            <AlertDescription>{messages.text}</AlertDescription>
          </Alert>
        )}

        {hasPromptPay && !hasBank && promptPayPanel}

        {!hasPromptPay && hasBank && bankPanel}

        {hasPromptPay && hasBank && (
          <Tabs defaultValue="promptpay" className="w-full">
            <TabsList aria-label={messages.tabListAriaLabel} className="grid w-full grid-cols-2 group-data-horizontal/tabs:h-13">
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
      </div>
      <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </p>

      <Dialog open={saveHelpOpen} onOpenChange={setSaveHelpOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{messages.saveHelpTitle}</DialogTitle>
            <DialogDescription>{messages.saveHelp}</DialogDescription>
          </DialogHeader>
          {qrPath && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={qrPath} alt={messages.alt} className="mx-auto w-full max-w-72 rounded-md bg-white p-3" />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
