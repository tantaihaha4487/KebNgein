import { billingValidateCollectionEditInputMessages as messages } from "@/i18n/messages/th/payments/billing";

import { bahtToSatang, isValidPositiveAmountBaht } from "@/lib/validation/amount";

export type CollectionEditInput = {
  title: string;
  reason: string | null;
  amountPerMemberSatang: number;
  dueDate: Date;
};

export function validateCollectionEditInput(raw: {
  title?: unknown;
  reason?: unknown;
  amountBaht?: unknown;
  dueDate?: unknown;
}): { valid: true; value: CollectionEditInput } | { valid: false; error: string } {
  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  const reasonText = typeof raw.reason === "string" ? raw.reason.trim() : "";
  const amountBaht = typeof raw.amountBaht === "number" || typeof raw.amountBaht === "string"
    ? Number(raw.amountBaht)
    : NaN;
  const dueDateText = typeof raw.dueDate === "string" ? raw.dueDate : "";
  const dueDate = new Date(dueDateText);

  if (!title || title.length > 200) return { valid: false, error: messages.pleaseError };
  if (!isValidPositiveAmountBaht(amountBaht)) return { valid: false, error: messages.error };
  if (!dueDateText || Number.isNaN(dueDate.getTime())) return { valid: false, error: messages.error2 };
  return {
    valid: true,
    value: {
      title,
      reason: reasonText || null,
      amountPerMemberSatang: bahtToSatang(amountBaht),
      dueDate,
    },
  };
}
