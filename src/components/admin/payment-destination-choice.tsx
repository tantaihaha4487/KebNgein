import { PaymentChannelLogo } from "@/components/ui/payment-channel-logo";
import { paymentDestinationUi as copy } from "@/i18n/messages/th/admin/payment-destination";
import {
  PAYMENT_DESTINATION_SOURCES,
  type PaymentDestinationSource,
  type PaymentDestinationSummary,
} from "@/lib/payment-destination/types";

export function PaymentDestinationDetails({ summary }: { summary: PaymentDestinationSummary }) {
  return (
    <span className="flex min-w-0 flex-col gap-1 break-words text-body-sm text-subtle-foreground">
      {summary.channels.map((channel) => (
        <span key={channel.kind} className="flex min-w-0 items-start gap-2">
          <span className="inline-flex min-h-6 shrink-0 items-center">
            <PaymentChannelLogo kind={channel.kind} bankName={channel.bankName} />
          </span>
          <span className="min-w-0 wrap-anywhere">
            {channel.kind === "promptpay" ? copy.promptPay : channel.bankName || copy.bank}
            {" · "}{channel.recipientName}{" · "}<span className="whitespace-nowrap">{channel.maskedIdentifier}</span>
          </span>
        </span>
      ))}
      {summary.blockReason && <span className="text-destructive">{summary.blockReason}</span>}
    </span>
  );
}

export function PaymentDestinationChoice({
  name, value, onChange, choices, batch, disabled,
}: {
  name: string;
  value: PaymentDestinationSource;
  onChange: (source: PaymentDestinationSource) => void;
  choices?: readonly PaymentDestinationSummary[];
  batch?: boolean;
  disabled?: boolean;
}) {
  return (
    <fieldset disabled={disabled} className="grid min-w-0 gap-2 sm:grid-cols-2">
      <legend className="mb-2 font-medium">{copy.legend}</legend>
      {PAYMENT_DESTINATION_SOURCES.map((source) => {
        const choice = choices?.find((item) => item.source === source);
        return (
          <label key={source} className="flex min-h-14 min-w-0 cursor-pointer items-start gap-3 rounded-md border px-3 py-3 has-checked:border-primary has-checked:bg-primary/5">
            <input
              type="radio"
              name={name}
              value={source}
              checked={value === source}
              onChange={() => onChange(source)}
              className="mt-1 size-4 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            />
            <span className="flex min-w-0 flex-col gap-1">
              <span className="font-medium">{source === "system_default" ? copy.system : batch ? copy.batchCohort : copy.cohort}</span>
              {choice && <PaymentDestinationDetails summary={choice} />}
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}
