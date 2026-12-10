/** Where a new collection's payment instructions come from. */
export type PaymentDestinationSource = "cohort" | "system_default";

export const PAYMENT_DESTINATION_SOURCES: readonly PaymentDestinationSource[] = ["cohort", "system_default"];

export type PaymentChannelSettings = {
  promptPayEnabled: boolean;
  promptPayId: string;
  promptPayRecipientName: string;
  bankTransferEnabled: boolean;
  bankName: string;
  bankAccountNumber: string;
  bankAccountName: string;
};

export const PAYMENT_CHANNEL_KEYS = [
  "promptPayEnabled",
  "promptPayId",
  "promptPayRecipientName",
  "bankTransferEnabled",
  "bankName",
  "bankAccountNumber",
  "bankAccountName",
] as const satisfies readonly (keyof PaymentChannelSettings)[];

/** Channel values frozen on a collection when it is issued. Disabled channels keep empty details. */
export type PaymentDestinationSnapshot = PaymentChannelSettings & { source: PaymentDestinationSource };

/** Masked, display-safe description of one destination choice. Never carries full account digits. */
export type PaymentDestinationSummary = {
  source: PaymentDestinationSource;
  ready: boolean;
  blockReason: string | null;
  channels: Array<{
    kind: "promptpay" | "bank_transfer";
    recipientName: string;
    bankName: string | null;
    maskedIdentifier: string;
  }>;
};

/** Mongoose documents may leave any channel field optional or null. */
export type PaymentChannelSettingsLike = {
  [K in keyof PaymentChannelSettings]?: PaymentChannelSettings[K] | null;
};

export function isPaymentDestinationSource(value: unknown): value is PaymentDestinationSource {
  return value === "cohort" || value === "system_default";
}
