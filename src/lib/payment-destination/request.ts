import { paymentDestinationMessages as messages } from "@/i18n/messages/th/payments/payment-destination";
import { isPaymentDestinationSource, type PaymentDestinationSource } from "@/lib/payment-destination/types";

export const PAYMENT_DESTINATION_CHANGED = "PAYMENT_DESTINATION_CHANGED";
export const PAYMENT_DESTINATION_UNAVAILABLE = "PAYMENT_DESTINATION_UNAVAILABLE";
export type PaymentDestinationErrorCode = typeof PAYMENT_DESTINATION_CHANGED | typeof PAYMENT_DESTINATION_UNAVAILABLE;

export type DestinationRequest = {
  paymentDestinationSource: PaymentDestinationSource;
  destinationHash: string | null;
};

const HASH_PATTERN = /^[0-9a-f]{64}$/;
const REQUEST_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Reads `paymentDestinationSource` (defaults to the cohort) and an optional `destinationHash`. */
export function parseDestinationRequest(
  raw: Record<string, unknown>,
): { valid: true; value: DestinationRequest } | { valid: false; error: string } {
  const source = raw.paymentDestinationSource ?? "cohort";
  if (!isPaymentDestinationSource(source)) return { valid: false, error: messages.invalidSource };
  const hash = raw.destinationHash ?? null;
  if (hash !== null && (typeof hash !== "string" || !HASH_PATTERN.test(hash))) {
    return { valid: false, error: messages.invalidHash };
  }
  return { valid: true, value: { paymentDestinationSource: source, destinationHash: hash } };
}

export function parseRequestId(raw: unknown): { valid: true; value: string | undefined } | { valid: false; error: string } {
  if (raw === undefined || raw === null) return { valid: true, value: undefined };
  if (typeof raw !== "string" || !REQUEST_ID_PATTERN.test(raw)) return { valid: false, error: messages.invalidRequestId };
  return { valid: true, value: raw.toLowerCase() };
}

/**
 * Decides whether a first-time confirmation may write. `liveHash` is null when the live
 * destination is unusable. A client that previewed a usable destination learns it changed;
 * one that never had a usable preview learns the destination is unavailable.
 */
export function checkDestinationConfirmation(
  liveHash: string | null,
  submittedHash: string | null,
): { ok: true } | { ok: false; code: PaymentDestinationErrorCode; error: string } {
  if (liveHash === null) {
    return submittedHash === null
      ? { ok: false, code: PAYMENT_DESTINATION_UNAVAILABLE, error: messages.unavailable }
      : { ok: false, code: PAYMENT_DESTINATION_CHANGED, error: messages.changed };
  }
  if (submittedHash !== liveHash) return { ok: false, code: PAYMENT_DESTINATION_CHANGED, error: messages.changed };
  return { ok: true };
}
