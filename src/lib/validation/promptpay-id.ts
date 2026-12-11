import { validationPromptpayIdMessages as messages } from "@/i18n/messages/th/errors/validation";

export type PromptPayIdType = "mobile" | "national_id";

/** Strips everything but digits — accepts input typed with dashes/spaces. */
export function normalizePromptPayId(raw: string): string {
  return raw.replace(/[^0-9]/g, "");
}

/**
 * Thai PromptPay IDs are either a 10-digit mobile number (leading 0) or a
 * 13-digit national ID / tax ID. `promptpay-qr` (used for QR generation)
 * accepts other digit-count targets too, but requirement §5.3/§23 only calls
 * out phone number and national ID formats for admin-entered settings.
 */
export function detectPromptPayIdType(normalized: string): PromptPayIdType | null {
  if (/^0\d{9}$/.test(normalized)) return "mobile";
  if (/^\d{13}$/.test(normalized)) return "national_id";
  return null;
}

export function isValidPromptPayId(raw: string): boolean {
  return detectPromptPayIdType(normalizePromptPayId(raw)) !== null;
}

/**
 * An empty PromptPay ID is treated as "not configured yet" rather than
 * invalid — cohort settings start with `promptPayId: ""`, and
 * other settings (email template, toggles) must still be saveable before an
 * admin has gotten around to entering one. Format validation only applies
 * once a value is actually present.
 */
export function validatePromptPayId(
  raw: string
): { valid: true; value: string; type: PromptPayIdType | null } | { valid: false; error: string } {
  if (raw.trim() === "") {
    return { valid: true, value: "", type: null };
  }
  const value = normalizePromptPayId(raw);
  const type = detectPromptPayIdType(value);
  if (!type) {
    return {
      valid: false,
      error: messages.error,
    };
  }
  return { valid: true, value, type };
}

/** Dashes for reading only; copy and QR generation use the raw digits. */
export function formatPromptPayIdForDisplay(raw: string): string {
  const value = normalizePromptPayId(raw);
  const type = detectPromptPayIdType(value);
  if (type === "mobile") return value.replace(/^(\d{3})(\d{3})(\d{4})$/, "$1-$2-$3");
  if (type === "national_id") return value.replace(/^(\d)(\d{4})(\d{5})(\d{2})(\d)$/, "$1-$2-$3-$4-$5");
  return raw;
}

/**
 * Masks the middle digits for confirmation-preview display, keeping enough
 * of the start/end visible for the admin to recognize it's the right ID
 * without exposing the full number in the UI.
 */
export function maskPromptPayId(raw: string): string {
  const value = normalizePromptPayId(raw);
  const keepStart = 3;
  const keepEnd = 4;
  if (value.length <= keepStart + keepEnd) return "•".repeat(value.length);
  const masked = "•".repeat(value.length - keepStart - keepEnd);
  return `${value.slice(0, keepStart)}${masked}${value.slice(value.length - keepEnd)}`;
}
