"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { LockKeyhole, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { problemReportMessages as messages } from "@/i18n/messages/th/common/problem-reports";
import type { ReportStatus } from "@/lib/problem-reports/contract";

export function MemberReplyForm({ id, status, replyLimitReached }: {
  id: string;
  status: ReportStatus;
  replyLimitReached: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  if (status === "resolved" || replyLimitReached) {
    return (
      <p className="flex items-start gap-2 rounded-lg border border-border bg-secondary/40 p-3 text-subtle-foreground">
        <LockKeyhole aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        {status === "resolved" ? messages.memberReplyClosed : messages.memberReplyLimit}
      </p>
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const reply = String(values.get("reply") ?? "").trim();
    setSaved(false);
    setError("");
    if (!reply) {
      setError(messages.memberReplyInvalid);
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(`/api/member/problem-reports/${id}/replies`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reply }),
      });
      if (!response.ok) {
        const result: { error?: string } = await response.json();
        setError(result.error ?? messages.saveError);
        return;
      }

      form.reset();
      setSaved(true);
      router.refresh();
    } catch {
      setError(messages.saveError);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid min-w-0 gap-3 rounded-lg border border-border bg-secondary/25 p-3 sm:p-4">
      <label className="font-medium" htmlFor="member-report-reply">{messages.memberReplyLabel}</label>
      <textarea
        className="w-full rounded-md border border-input bg-background px-3 py-2 outline-none focus-visible:ring-3 focus-visible:ring-ring"
        id="member-report-reply" name="reply" rows={4} required maxLength={1000}
        readOnly={busy} aria-describedby="member-report-reply-hint"
      />
      <p id="member-report-reply-hint" className="text-subtle-foreground">{messages.memberReplyHint}</p>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {saved && <p role="status" className="text-success-foreground">{messages.memberReplySent}</p>}
      <Button className="w-fit" type="submit" disabled={busy}><Send aria-hidden="true" />{busy ? messages.submitting : messages.memberReplySubmit}</Button>
    </form>
  );
}
