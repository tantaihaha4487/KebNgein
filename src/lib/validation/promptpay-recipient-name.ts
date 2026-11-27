import { validationPromptpayRecipientNameMessages as messages } from "@/i18n/messages/th/errors/validation";
import { formatMessage } from "@/i18n/format-message";

export const PROMPTPAY_RECIPIENT_NAME_MAX_LENGTH = 100;

export type PromptPayRecipientNameResult =
  | { valid: true; value: string }
  | { valid: false; error: string };

/** Trim an optional PromptPay account display name and enforce its storage limit. */
export function normalizePromptPayRecipientName(input: unknown): PromptPayRecipientNameResult {
  if (typeof input !== "string") {
    return { valid: false, error: messages.error };
  }

  const value = input.trim();
  if (value.length > PROMPTPAY_RECIPIENT_NAME_MAX_LENGTH) {
    return {
      valid: false,
      error: formatMessage(messages.error2, { PROMPTPAY_RECIPIENT_NAME_MAX_LENGTH: `${PROMPTPAY_RECIPIENT_NAME_MAX_LENGTH}` }),
    };
  }

  return { valid: true, value };
}
