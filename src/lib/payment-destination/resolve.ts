import { paymentDestinationMessages as messages } from "@/i18n/messages/th/payments/payment-destination";
import { normalizeBankAccountNumber, validateBankAccountSettings } from "@/lib/validation/bank-account";
import { normalizePromptPayId, validatePromptPayId } from "@/lib/validation/promptpay-id";
import { normalizePromptPayRecipientName } from "@/lib/validation/promptpay-recipient-name";
import {
  isPaymentDestinationSource,
  PAYMENT_CHANNEL_KEYS,
  type PaymentChannelSettings,
  type PaymentChannelSettingsLike,
  type PaymentDestinationSnapshot,
  type PaymentDestinationSource,
  type PaymentDestinationSummary,
} from "@/lib/payment-destination/types";

type StoredSnapshot = { [K in keyof PaymentDestinationSnapshot]?: unknown } | null | undefined;

/**
 * Applies a collection's frozen destination onto the caller's settings. Only the seven channel
 * fields are replaced; everything else (email template, toggles) still comes from `legacy`.
 * Collections issued before snapshots existed, and recurring ones, keep `legacy` unchanged.
 */
export function resolveCollectionPaymentDestination<T extends PaymentChannelSettingsLike>(
  collection: { paymentDestination?: StoredSnapshot },
  legacy: T,
): T {
  const snapshot = collection.paymentDestination;
  if (!snapshot || !isPaymentDestinationSource(snapshot.source)) return legacy;
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  return {
    ...legacy,
    promptPayEnabled: snapshot.promptPayEnabled === true,
    promptPayId: text(snapshot.promptPayId),
    promptPayRecipientName: text(snapshot.promptPayRecipientName),
    bankTransferEnabled: snapshot.bankTransferEnabled === true,
    bankName: text(snapshot.bankName),
    bankAccountNumber: text(snapshot.bankAccountNumber),
    bankAccountName: text(snapshot.bankAccountName),
  };
}

/** Shows only the last four digits, so neither previews nor errors reveal a full destination. */
export function maskDestinationIdentifier(raw: string): string {
  const digits = raw.replace(/[^0-9]/g, "");
  return `••••${digits.slice(-4)}`;
}

/** An admin can paste a destination into a display-name field as well. */
function displaySafeName(name: string): string {
  return name.replace(/[0-9๐-๙](?:[\s\p{Pd}]*[0-9๐-๙]){6,}/gu, "•••");
}

function hasControlCharacters(value: string): boolean {
  return /[\p{Cc}\p{Zl}\p{Zp}]/u.test(value);
}

export type IssuanceDestination = {
  summary: PaymentDestinationSummary;
  /** The exact channel set a new collection would freeze; null while the source is unusable. */
  snapshot: PaymentDestinationSnapshot | null;
};

/**
 * Strict rules for issuing a new collection: every enabled channel must have a valid account ID
 * and owner name, and at least one channel must be enabled. The same normalized values feed the
 * masked summary, the confirmation hash, and the persisted snapshot.
 */
export function normalizeIssuanceDestination(
  raw: PaymentChannelSettingsLike | null | undefined,
  source: PaymentDestinationSource,
): IssuanceDestination {
  const settings = raw ?? {};
  const channels: PaymentDestinationSummary["channels"] = [];
  const values: PaymentChannelSettings = {
    promptPayEnabled: false, promptPayId: "", promptPayRecipientName: "",
    bankTransferEnabled: false, bankName: "", bankAccountNumber: "", bankAccountName: "",
  };
  let blockReason: string | null = null;

  if (settings.promptPayEnabled === true) {
    const id = validatePromptPayId(settings.promptPayId ?? "");
    const recipient = normalizePromptPayRecipientName(settings.promptPayRecipientName ?? "");
    if (id.valid && id.value && recipient.valid && recipient.value && !hasControlCharacters(recipient.value)) {
      Object.assign(values, { promptPayEnabled: true, promptPayId: id.value, promptPayRecipientName: recipient.value });
      channels.push({
        kind: "promptpay",
        recipientName: displaySafeName(recipient.value),
        bankName: null,
        maskedIdentifier: maskDestinationIdentifier(normalizePromptPayId(id.value)),
      });
    } else {
      blockReason = messages.promptPayIncomplete;
    }
  }

  if (settings.bankTransferEnabled === true) {
    const bank = validateBankAccountSettings({
      bankName: settings.bankName ?? "",
      bankAccountNumber: settings.bankAccountNumber ?? "",
      bankAccountName: settings.bankAccountName ?? "",
    });
    if (bank.valid && bank.configured) {
      Object.assign(values, { bankTransferEnabled: true, ...bank.value });
      channels.push({
        kind: "bank_transfer",
        recipientName: displaySafeName(bank.value.bankAccountName),
        bankName: displaySafeName(bank.value.bankName),
        maskedIdentifier: maskDestinationIdentifier(normalizeBankAccountNumber(bank.value.bankAccountNumber)),
      });
    } else {
      blockReason ??= messages.bankIncomplete;
    }
  }

  if (!blockReason && channels.length === 0) {
    blockReason = source === "cohort" ? messages.cohortNoChannel : messages.systemNoChannel;
  }
  const ready = blockReason === null;
  return {
    summary: { source, ready, blockReason, channels },
    snapshot: ready ? { ...values, source } : null,
  };
}

/** Stable field order for hashing and comparing snapshots. */
export function canonicalSnapshot(snapshot: PaymentDestinationSnapshot): Array<string | boolean> {
  return [snapshot.source, ...PAYMENT_CHANNEL_KEYS.map((key) => snapshot[key])];
}

/** Rebuilds the display summary of a frozen snapshot, for resumed batches and audit metadata. */
export function summarizeSnapshot(snapshot: PaymentDestinationSnapshot): PaymentDestinationSummary {
  return normalizeIssuanceDestination(snapshot, snapshot.source).summary;
}
