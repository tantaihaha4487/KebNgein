import { validationStudentIdMessages as messages } from "@/i18n/messages/th/errors/validation";

import { STUDENT_ID_LENGTH } from "@/lib/constants";

/**
 * Trims surrounding whitespace, then requires exactly 11 numeric-only characters.
 * Letters, symbols, and wrong lengths are all rejected.
 */
export function normalizeStudentId(raw: string): string {
  return raw.trim();
}

export function isValidStudentId(raw: string): boolean {
  const value = normalizeStudentId(raw);
  return new RegExp(`^\\d{${STUDENT_ID_LENGTH}}$`).test(value);
}

export function validateStudentId(raw: string): { valid: true; value: string } | { valid: false; error: string } {
  const value = normalizeStudentId(raw);
  if (!isValidStudentId(value)) {
    return { valid: false, error: messages.error };
  }
  return { valid: true, value };
}
