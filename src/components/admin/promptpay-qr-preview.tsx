"use client";

import { adminPromptpayQrPreviewMessages as messages } from "@/i18n/messages/th/admin/admin";
import { formatMessage } from "@/i18n/format-message";


import { useEffect, useState } from "react";
import { QrCodeIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { generatePromptPayQrDataUrl } from "@/lib/qr/promptpay";

/** The last generation attempt. `url: null` means that id could not be encoded. */
type Result = { id: string; url: string | null };

/**
 * Live QR preview for the PromptPay ID being typed.
 *
 * A masked number ("081••••234") lets an admin confirm they typed *a* number, not that they
 * typed *their* number — a transposed digit inside the mask is invisible, and the first
 * person to find out is a member paying a stranger. Scanning this preview shows the
 * destination account name in the banking app, which is the only check that actually
 * catches that.
 *
 * Deliberately generated with no amount pinned: an open-amount QR is the one a bank app will
 * show the recipient for without asking to confirm a transfer, and the amount on a real
 * payment QR differs per member anyway. It goes through the same
 * `generatePromptPayQrDataUrl()` the member payment page uses, so what an admin verifies
 * here is the same generator that bills people.
 */
export function PromptPayQrPreview({
  promptPayId,
  unsaved,
}: {
  /** Normalized and already validated. Empty string renders the placeholder. */
  promptPayId: string;
  /** True when this differs from the currently-saved ID, so the preview isn't mistaken for live config. */
  unsaved: boolean;
}) {
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    if (!promptPayId) return;
    // `promptpay-qr` accepts digit patterns our own validator doesn't, and vice versa, so a
    // generation failure is a real possibility rather than a theoretical one.
    let cancelled = false;
    generatePromptPayQrDataUrl(promptPayId)
      .then((url) => {
        if (!cancelled) setResult({ id: promptPayId, url });
      })
      .catch(() => {
        if (!cancelled) setResult({ id: promptPayId, url: null });
      });
    return () => {
      cancelled = true;
    };
  }, [promptPayId]);

  // Everything below is derived, so clearing the field needs no state write — and while a new
  // id is still encoding, the previous QR stays up rather than flashing the placeholder.
  const settled = result?.id === promptPayId;
  const dataUrl = promptPayId ? (result?.url ?? null) : null;
  const failed = Boolean(promptPayId) && settled && result?.url === null;

  return (
    // Sits under the field it previews, left-aligned with it, so it reads as that field's
    // output rather than as a separate thing competing with the form.
    <div className="flex flex-col items-start gap-2 border-t border-border pt-4">
      {/* Same box either way so the form doesn't reflow while the admin types. */}
      <div className="flex size-44 items-center justify-center rounded-md border border-border bg-white p-3 shadow-sm">
        {dataUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={dataUrl} alt={formatMessage(messages.alt, { promptPayId: `${promptPayId}` })} className="size-full" />
        ) : (
          <div className="flex flex-col items-center gap-2 px-2 text-center">
            <QrCodeIcon className="size-8 text-subtle-foreground/50" aria-hidden />
            <span className="text-caption text-subtle-foreground">
              {failed ? messages.create : messages.text}
            </span>
          </div>
        )}
      </div>

      {dataUrl && (
        <div className="flex flex-col items-start gap-1.5">
          {unsaved && <Badge variant="warning">{messages.copy}</Badge>}
          <p className="text-caption text-subtle-foreground">{messages.copy2}</p>
        </div>
      )}
    </div>
  );
}
