"use client";

import { providersFormFeedbackToastMessages as messages } from "@/i18n/messages/th/common/providers";


import { useEffect, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";

/**
 * Turns `?error=` / `?ok=` redirects into toasts.
 *
 * Ten admin dialogs are plain `<form action="/api/..." method="POST">` server components
 * with no client JS at all. They reported success and failure by redirecting back with a
 * query param that, on most pages, nothing ever rendered — the user submitted a form and
 * the screen simply looked the same.
 *
 * Mounting this in the route-group layout gives every one of them real feedback without
 * converting a single dialog into a client component. The param is stripped afterwards so
 * a refresh or a back-navigation doesn't replay a stale message.
 */
const ERROR_MESSAGES: Record<string, string> = {
  // Student records
  "invalid-student-id": messages.invalidStudentId,
  "missing-full-name": messages.missingFullName,
  "duplicate-student-id": messages.duplicateStudentId,
  // Notifications
  "not-retryable": messages.notRetryable,
  // Billing cycles
  "missing-name": messages.missingName,
  "missing-title-template": messages.missingTitleTemplate,
  "invalid-amount": messages.invalidAmount,
  "invalid-interval": messages.invalidInterval,
  "invalid-due-in-days": messages.invalidDueInDays,
  "invalid-start-date": messages.invalidStartDate,
  // Shared
  "not-found": messages.notFound,
  forbidden: messages.forbidden,
  invalid: messages.invalid,
};

const SUCCESS_MESSAGES: Record<string, string> = {
  "student-id-linked": messages.studentIdLinked,
  "admin-ready": messages.adminReady,
  created: messages.created,
  updated: messages.updated,
  deleted: messages.deleted,
  approved: messages.approved,
  rejected: messages.rejected,
  toggled: messages.toggled,
  imported: messages.imported,
  queued: messages.queued,
  "1": messages.text,
};

export function FormFeedbackToast() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // Guards against React 18 StrictMode double-invoking the effect and firing two toasts.
  const lastHandled = useRef<string | null>(null);

  const error = searchParams.get("error");
  const ok = searchParams.get("ok");

  useEffect(() => {
    if (!error && !ok) return;

    const key = `${pathname}?error=${error ?? ""}&ok=${ok ?? ""}`;
    if (lastHandled.current === key) return;
    lastHandled.current = key;

    if (error) {
      toast.error(ERROR_MESSAGES[error] ?? messages.errorToast);
    } else if (ok) {
      toast.success(SUCCESS_MESSAGES[ok] ?? messages.text);
    }

    const next = new URLSearchParams(searchParams.toString());
    next.delete("error");
    next.delete("ok");
    const query = next.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }, [error, ok, pathname, router, searchParams]);

  return null;
}
