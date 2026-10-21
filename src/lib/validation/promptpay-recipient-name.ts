export const PROMPTPAY_RECIPIENT_NAME_MAX_LENGTH = 100;

export type PromptPayRecipientNameResult =
  | { valid: true; value: string }
  | { valid: false; error: string };

/** Trim an optional PromptPay account display name and enforce its storage limit. */
export function normalizePromptPayRecipientName(input: unknown): PromptPayRecipientNameResult {
  if (typeof input !== "string") {
    return { valid: false, error: "ชื่อผู้รับเงินต้องเป็นข้อความ" };
  }

  const value = input.trim();
  if (value.length > PROMPTPAY_RECIPIENT_NAME_MAX_LENGTH) {
    return {
      valid: false,
      error: `ชื่อผู้รับเงินต้องไม่เกิน ${PROMPTPAY_RECIPIENT_NAME_MAX_LENGTH} ตัวอักษร`,
    };
  }

  return { valid: true, value };
}
