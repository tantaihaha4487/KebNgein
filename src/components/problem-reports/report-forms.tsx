"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ImageIcon, ShieldAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { problemReportMessages as messages } from "@/i18n/messages/th/common/problem-reports";
import { problemReportScreenshotMessages as screenshotMessages } from "@/i18n/messages/th/common/problem-report-screenshots";
import { REPORT_SCREENSHOT_MAX_BYTES, REPORT_SCREENSHOT_MIME_TYPES } from "@/lib/problem-reports/screenshot-contract";
import { memberReportsPath, REPORT_CATEGORIES, REPORT_STATUSES, type ReportStatus } from "@/lib/problem-reports/contract";
import { REPORT_UPDATED_EVENT } from "./counts-provider";

const fieldClass = "w-full rounded-md border border-input bg-background px-3 py-2 text-body-sm outline-none focus-visible:ring-3 focus-visible:ring-ring";
const labelClass = "flex flex-col gap-1.5 text-body-sm font-medium";
type Result = { id?: string; error?: string };

export function NewReportForm({
  payments, selectedPaymentId,
}: {
  payments: { id: string; title: string }[];
  selectedPaymentId?: string;
}) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [screenshotError, setScreenshotError] = useState("");
  const [screenshot, setScreenshot] = useState<{ file: File; url: string } | null>(null);
  const screenshotInput = useRef<HTMLInputElement>(null);

  useEffect(() => () => {
    if (screenshot) URL.revokeObjectURL(screenshot.url);
  }, [screenshot]);

  function chooseScreenshot(file: File | undefined) {
    setError("");
    if (!file) {
      setScreenshot(null);
      setScreenshotError("");
      return;
    }
    const validationError = file.size > REPORT_SCREENSHOT_MAX_BYTES
      ? screenshotMessages.tooLarge
      : !file.size || (file.type && !REPORT_SCREENSHOT_MIME_TYPES.some((type) => type === file.type))
        ? screenshotMessages.invalid
        : "";
    if (validationError) {
      if (screenshotInput.current) screenshotInput.current.value = "";
      setScreenshot(null);
      setScreenshotError(validationError);
      return;
    }
    setScreenshotError("");
    setScreenshot({ file, url: URL.createObjectURL(file) });
  }

  function removeScreenshot() {
    if (screenshotInput.current) {
      screenshotInput.current.value = "";
      screenshotInput.current.focus();
    }
    chooseScreenshot(undefined);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || screenshotError) return;
    const values = new FormData(event.currentTarget);
    if (screenshot) values.set("screenshot", screenshot.file);
    setError("");
    setBusy(true);
    try {
      const response = await fetch("/api/member/problem-reports", {
        method: "POST",
        ...(screenshot ? { body: values } : {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            category: values.get("category"),
            details: values.get("details"),
            paymentId: values.get("paymentId") || undefined,
          }),
        }),
      });
      const result: Result = await response.json();
      if (response.ok && result.id) {
        router.push(`${memberReportsPath}/${result.id}`);
        router.refresh();
        return;
      }
      setError(result.error || messages.saveError);
    } catch {
      setError(messages.saveError);
    }
    setBusy(false);
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className={labelClass}>
        <label htmlFor="support-report-category">{messages.category}</label>
        <select className={fieldClass} id="support-report-category" name="category" defaultValue={selectedPaymentId ? "payment" : "other"}>
          {REPORT_CATEGORIES.map((category) => <option key={category} value={category}>{messages.categories[category]}</option>)}
        </select>
      </div>
      <div className={labelClass}>
        <label htmlFor="support-report-payment">{messages.payment}</label>
        <select className={fieldClass} id="support-report-payment" name="paymentId" defaultValue={selectedPaymentId ?? ""}>
          <option value="">{messages.noPayment}</option>
          {payments.map((payment) => <option key={payment.id} value={payment.id}>{payment.title}</option>)}
        </select>
      </div>
      <div className={labelClass}>
        <label htmlFor="support-report-details">{messages.details}</label>
        <textarea className={fieldClass} id="support-report-details" name="details" rows={5} required maxLength={2000} aria-describedby="report-details-hint" />
        <span className="font-normal text-subtle-foreground" id="report-details-hint">{messages.detailHint}</span>
      </div>
      <div className="grid min-w-0 gap-3 rounded-lg border border-border bg-secondary/25 p-3 text-body-sm sm:p-4">
        <label htmlFor="support-report-screenshot" className="flex items-center gap-2 font-semibold">
          <ImageIcon aria-hidden="true" className="size-4 shrink-0 text-primary" />
          {screenshotMessages.field}
        </label>
        <input
          ref={screenshotInput}
          className={`${fieldClass} min-h-11 min-w-0 overflow-hidden file:mr-2 file:rounded-md file:border-0 file:bg-primary-soft file:px-2 file:py-1 file:font-medium file:text-primary-soft-foreground`}
          id="support-report-screenshot"
          name="screenshot"
          type="file"
          accept={REPORT_SCREENSHOT_MIME_TYPES.join(",")}
          aria-describedby={`report-screenshot-hint report-screenshot-privacy${screenshotError ? " report-screenshot-error" : ""}`}
          aria-invalid={Boolean(screenshotError)}
          disabled={busy}
          onChange={(event) => chooseScreenshot(event.target.files?.[0])}
        />
        <span className="font-normal text-subtle-foreground" id="report-screenshot-hint">{screenshotMessages.hint}</span>
        <p className="flex items-start gap-2 rounded-md border border-border bg-card p-3 text-subtle-foreground" id="report-screenshot-privacy">
          <ShieldAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />
          {screenshotMessages.privacy}
        </p>
        {screenshotError && <p id="report-screenshot-error" role="alert" className="text-destructive">{screenshotError}</p>}
        {screenshot && (
          <figure className="grid min-w-0 gap-2 rounded-lg border border-border bg-card p-3">
            {/* Keep the temporary object URL local, not in the image optimizer. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={screenshot.url} alt={screenshotMessages.preview} className="max-h-64 max-w-full justify-self-start rounded-md object-contain" />
            <figcaption className="wrap-anywhere text-caption text-subtle-foreground">{screenshot.file.name}</figcaption>
          </figure>
        )}
        {(screenshot || screenshotError) && (
          <Button type="button" variant="outline" className="w-fit" disabled={busy} onClick={removeScreenshot}>
            <X aria-hidden="true" />{screenshot ? screenshotMessages.remove : screenshotMessages.dismiss}
          </Button>
        )}
      </div>
      {error && <p role="alert" className="text-body-sm text-destructive">{error}</p>}
      <Button type="submit" className="w-fit" disabled={busy || Boolean(screenshotError)}>{busy ? messages.submitting : messages.submit}</Button>
    </form>
  );
}

export function ModerateReportForm({ id, status, revision, replyLimitReached }: { id: string; status: ReportStatus; revision: number; replyLimitReached: boolean }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    setSaved(false);
    setError("");
    setBusy(true);
    try {
      const response = await fetch(`/api/admin/system/problem-reports/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: values.get("status"), reply: values.get("reply") ?? undefined, revision }),
      });
      if (!response.ok) {
        const result: Result = await response.json();
        setError(result.error || messages.saveError);
      } else {
        // Clear only the sent draft. Resetting the whole form would briefly restore
        // the old status before the next server render.
        const reply = form.elements.namedItem("reply");
        if (reply instanceof HTMLTextAreaElement) reply.value = "";
        setSaved(true);
        window.dispatchEvent(new Event(REPORT_UPDATED_EVENT));
        router.refresh();
      }
    } catch {
      setError(messages.saveError);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className={labelClass}>
        <label htmlFor="support-report-status">{messages.status}</label>
        <select key={revision} className={fieldClass} id="support-report-status" name="status" defaultValue={status}>
          {REPORT_STATUSES.map((option) => <option key={option} value={option}>{messages.statuses[option]}</option>)}
        </select>
      </div>
      <div className={labelClass}>
        <label htmlFor="support-report-reply">{messages.reply}</label>
        <textarea className={fieldClass} id="support-report-reply" name="reply" rows={4} maxLength={1000} disabled={replyLimitReached} aria-describedby={replyLimitReached ? "reply-limit" : undefined} />
        {replyLimitReached && <p id="reply-limit" className="font-normal text-subtle-foreground">{messages.replyLimit}</p>}
      </div>
      {error && <p role="alert" className="text-body-sm text-destructive">{error}</p>}
      {saved && <p role="status" className="text-body-sm text-success-foreground">{messages.saved}</p>}
      <Button type="submit" className="w-fit" disabled={busy}>{busy ? messages.submitting : messages.save}</Button>
    </form>
  );
}
