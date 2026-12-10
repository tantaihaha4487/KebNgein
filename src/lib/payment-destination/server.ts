import { createHmac, randomBytes } from "node:crypto";
import type { Types } from "mongoose";
import { getEditableCohortSettings } from "@/lib/cohorts";
import { getSettings } from "@/lib/settings/get-settings";
import {
  canonicalSnapshot,
  normalizeIssuanceDestination,
  type IssuanceDestination,
} from "@/lib/payment-destination/resolve";
import {
  PAYMENT_CHANNEL_KEYS,
  PAYMENT_DESTINATION_SOURCES,
  type PaymentChannelSettings,
  type PaymentDestinationSnapshot,
  type PaymentDestinationSource,
  type PaymentDestinationSummary,
} from "@/lib/payment-destination/types";

export type CentralPaymentChannels = PaymentChannelSettings & { settingsRevision: number };

/** Full central account values. Callers must already be Super-admin authorized. */
export async function getCentralPaymentChannels(): Promise<CentralPaymentChannels> {
  const stored = (await getSettings()).paymentChannels;
  return {
    settingsRevision: stored?.settingsRevision ?? 0,
    promptPayEnabled: stored?.promptPayEnabled === true,
    promptPayId: stored?.promptPayId ?? "",
    promptPayRecipientName: stored?.promptPayRecipientName ?? "",
    bankTransferEnabled: stored?.bankTransferEnabled === true,
    bankName: stored?.bankName ?? "",
    bankAccountNumber: stored?.bankAccountNumber ?? "",
    bankAccountName: stored?.bankAccountName ?? "",
  };
}

/** Raw saved channels of a source, including disabled details, for masking literal copies in previews. */
export async function getStoredPaymentChannels(
  groupId: string | Types.ObjectId,
  source: PaymentDestinationSource,
): Promise<PaymentChannelSettings> {
  if (source === "system_default") return getCentralPaymentChannels();
  const settings = await getEditableCohortSettings(groupId);
  return Object.fromEntries(PAYMENT_CHANNEL_KEYS.map((key) => [
    key,
    typeof settings[key] === "boolean" ? settings[key] : settings[key] ?? "",
  ])) as PaymentChannelSettings;
}

/** Live destination a new collection in `groupId` would freeze for `source`. */
export async function loadIssuanceDestination(
  groupId: string | Types.ObjectId,
  source: PaymentDestinationSource,
): Promise<IssuanceDestination> {
  return normalizeIssuanceDestination(await getStoredPaymentChannels(groupId, source), source);
}

/** Both masked choices, in contract order (cohort first). */
export async function getPaymentDestinationOptions(groupId: string): Promise<PaymentDestinationSummary[]> {
  const options = await Promise.all(
    PAYMENT_DESTINATION_SOURCES.map((source) => loadIssuanceDestination(groupId, source)),
  );
  return options.map((option) => option.summary);
}

// A keyed hash, because a plain digest of a 10-digit PromptPay number is easy to brute-force.
// Without AUTH_SECRET a per-process key still works: a restart only forces a fresh preview.
const fallbackHashKey = randomBytes(32);

function destinationHashKey(): string | Buffer {
  const secret = process.env.AUTH_SECRET;
  return secret ? `kebngein-payment-destination:${secret}` : fallbackHashKey;
}

/** Binds a confirmation to the exact destinations shown in its preview. */
export function computeDestinationHash(
  entries: ReadonlyArray<{ groupId: string | Types.ObjectId; snapshot: PaymentDestinationSnapshot }>,
): string {
  const canonical = entries
    .map((entry) => [String(entry.groupId), ...canonicalSnapshot(entry.snapshot)])
    .sort((left, right) => String(left[0]).localeCompare(String(right[0])));
  return createHmac("sha256", destinationHashKey()).update(JSON.stringify(canonical)).digest("hex");
}
