import { MailIcon } from "lucide-react";
import { adminSettingsFormMessages as messages } from "@/i18n/messages/th/admin/admin";
import { productMessages } from "@/i18n/messages/th/common/product";
import {
  renderCollectionNoticePreview,
  type CollectionNoticeDestinations,
  type CollectionNoticePaymentChannels,
} from "@/lib/email/render-notification";

export function CollectionEmailPreview({
  subject,
  body,
  settings,
  knownDestinations,
  appDisplayName = productMessages.shortName,
}: {
  subject: string;
  body: string;
  settings: CollectionNoticePaymentChannels;
  knownDestinations?: readonly CollectionNoticeDestinations[];
  appDisplayName?: string;
}) {
  const preview = renderCollectionNoticePreview({ subject, body }, { ...settings, appDisplayName }, knownDestinations);

  return (
    <section
      aria-label={messages.copy12}
      className="overflow-hidden rounded-xl border border-border bg-card"
      data-testid="collection-email-preview"
    >
      <div className="flex items-center gap-2 border-b border-border px-4 py-3">
        <MailIcon className="size-4 shrink-0 text-subtle-foreground" aria-hidden />
        <p className="text-body-sm font-medium">{messages.copy12}</p>
      </div>
      <div className="border-b border-border px-4 py-3">
        <p className="text-caption text-subtle-foreground">{messages.copy7}</p>
        <p className="mt-1 wrap-anywhere text-body-sm font-semibold">{preview.subject}</p>
      </div>
      <iframe
        className="block h-[min(76vh,55rem)] min-h-96 w-full border-0"
        sandbox=""
        srcDoc={preview.html}
        title={messages.copy12}
      />
    </section>
  );
}
