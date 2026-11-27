import { billingValidateUrgentCollectionInputMessages as messages } from "@/i18n/messages/th/payments/billing";

import { bahtToSatang, isValidPositiveAmountBaht } from "@/lib/validation/amount";

export type UrgentCollectionInput = {
  title: string;
  reason: string;
  amountSatang: number;
  dueDate: Date;
};

/** Requirement §14.1: title, reason, amount, and due date are all required for an urgent collection. */
export function validateUrgentCollectionInput(raw: {
  title?: unknown;
  reason?: unknown;
  amountBaht?: unknown;
  dueDate?: unknown;
}): { valid: true; value: UrgentCollectionInput } | { valid: false; error: string } {
  const title = String(raw.title ?? "").trim();
  const reason = String(raw.reason ?? "").trim();
  const amountBaht = Number(raw.amountBaht);
  const dueDate = new Date(String(raw.dueDate ?? ""));

  if (!title) return { valid: false, error: messages.pleaseError };
  if (!reason) return { valid: false, error: messages.pleaseError2 };
  if (!isValidPositiveAmountBaht(amountBaht)) return { valid: false, error: messages.error };
  if (Number.isNaN(dueDate.getTime())) return { valid: false, error: messages.error2 };

  return { valid: true, value: { title, reason, amountSatang: bahtToSatang(amountBaht), dueDate } };
}
