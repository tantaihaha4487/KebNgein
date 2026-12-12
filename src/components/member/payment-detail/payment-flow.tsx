"use client";

import { useState } from "react";
import { memberPaymentsPaymentIdPageMessages as messages } from "@/i18n/messages/th/payments/app";
import { PromptPayActions } from "@/components/member/promptpay-actions";
import { SlipUploadForm } from "@/components/member/slip-upload-form";

type TransferProps = Omit<React.ComponentProps<typeof PromptPayActions>, "collapsed" | "onExpand">;
type SlipProps = Omit<React.ComponentProps<typeof SlipUploadForm>, "onFileChange">;

function Zone({ title, description, children, ...props }: React.ComponentProps<"section"> & { title: string; description: string }) {
  return (
    <section className="flex min-w-0 flex-col gap-4 rounded-md border border-border bg-card p-4 sm:p-5" {...props}>
      <div className="flex flex-col gap-1">
        <h2 className="font-heading text-h3 text-foreground">{title}</h2>
        <p className="text-body-sm text-subtle-foreground">{description}</p>
      </div>
      {children}
    </section>
  );
}

/** Transfer and slip side by side from lg; below it, an attached slip folds the QR away. */
export function PaymentFlow({ transfer, slip }: { transfer: TransferProps; slip: SlipProps }) {
  const [hasSlip, setHasSlip] = useState(false);
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="grid min-w-0 gap-4 lg:grid-cols-2 lg:items-start">
      <Zone title={messages.copy15} description={messages.copy16}>
        <PromptPayActions {...transfer} collapsed={hasSlip && !expanded} onExpand={() => setExpanded(true)} />
      </Zone>
      <Zone title={messages.copy17} description={messages.copy18}>
        <SlipUploadForm
          {...slip}
          onFileChange={(next) => {
            setHasSlip(next);
            setExpanded(false);
          }}
        />
      </Zone>
    </div>
  );
}
