import { onboardingSupportContactActionMessages as messages } from "@/i18n/messages/th/auth/onboarding";

import { ExternalLinkIcon, MessageCircleIcon } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { SupportContact } from "@/lib/settings/support-contact";

/** The one next step on a blocked onboarding page: reach the admin the system names. */
export function SupportContactAction({ contact }: { contact: SupportContact }) {
  if (contact.kind === "none") return null;

  if (contact.kind === "text") {
    return (
      <div className="flex w-full flex-col gap-1 rounded-md border border-border bg-secondary/40 px-4 py-3 text-left">
        <p className="text-caption text-subtle-foreground">{messages.copy}</p>
        <p className="text-body-sm font-medium text-foreground [overflow-wrap:anywhere]">{contact.text}</p>
      </div>
    );
  }

  const external = contact.href.startsWith("http");
  return (
    <div className="flex w-full flex-col items-center gap-1.5">
      {/* A plain anchor styled as a button: Base UI's Button would give it role="button". */}
      <a
        href={contact.href}
        className={cn(buttonVariants({ size: "lg" }), "w-full")}
        {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      >
        <MessageCircleIcon aria-hidden />{messages.copy2}{external && <><ExternalLinkIcon aria-hidden className="size-4" /><span className="sr-only">{messages.copy3}</span></>}
      </a>
      <p className="text-caption text-subtle-foreground [overflow-wrap:anywhere]">{contact.text}</p>
    </div>
  );
}
