/**
 * The system-wide admin contact shown when someone cannot get in (closed cohort,
 * disabled account). Pure, so both the settings API and the pages can use it.
 */

export const SUPPORT_CONTACT_MAX_LENGTH = 200;

export type SupportContact =
  | { kind: "none" }
  | { kind: "link"; href: string; text: string }
  | { kind: "text"; text: string };

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Returns a Thai error message, or null when the value can be saved. */
export function validateSupportContact(value: string): string | null {
  const text = value.trim();
  if (text.length > SUPPORT_CONTACT_MAX_LENGTH) {
    return `ช่องทางติดต่อต้องไม่เกิน ${SUPPORT_CONTACT_MAX_LENGTH} ตัวอักษร`;
  }
  // Plain text like "LINE: @group" is fine (it renders as text); a script/data URL is a mistake.
  if (/^(javascript|data|vbscript|file):/i.test(text)) {
    return "ลิงก์ต้องขึ้นต้นด้วย https:// หรือ mailto:";
  }
  if (/^https?:/i.test(text) && !URL.canParse(text)) return "ลิงก์ไม่ถูกต้อง";
  return null;
}

/** Only http(s), mailto and plain e-mail addresses become links; anything else is text. */
export function parseSupportContact(value: string | null | undefined): SupportContact {
  const text = (value ?? "").trim();
  if (!text) return { kind: "none" };
  if (/^https?:\/\//i.test(text) && URL.canParse(text)) return { kind: "link", href: text, text };
  if (/^mailto:/i.test(text)) return { kind: "link", href: text, text: text.slice("mailto:".length) };
  if (EMAIL_PATTERN.test(text)) return { kind: "link", href: `mailto:${text}`, text };
  return { kind: "text", text };
}
