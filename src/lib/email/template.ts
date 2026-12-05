import { emailTemplateMessages as messages } from "@/i18n/messages/th/email/email";
import { productMessages } from "@/i18n/messages/th/common/product";
import { formatMessage } from "@/i18n/format-message";

/** Requirement §19.4: the global email template's known placeholders. */
export const REQUIRED_PLACEHOLDERS = [
  "memberName",
  "amount",
  "originalAmount",
  "creditApplied",
  "carriedDebt",
  "netAmountDue",
  "collectionTitle",
  "reason",
  "dueDate",
  "paymentUrl",
  "promptPayId",
  "paymentChannels",
] as const;

export const OPTIONAL_PLACEHOLDERS = [
  "appName",
  "cycleName",
  "studentId",
  "bankName",
  "bankAccountNumber",
  "bankAccountName",
] as const;

/**
 * Still substituted, still valid to save, but not offered in the admin placeholder
 * list: `{balanceApplied}` is the single signed credit-or-debt figure that
 * `{creditApplied}` + `{carriedDebt}` replaced (see lib/billing/balance-breakdown.ts).
 * Kept accepted so a template an admin customised around it doesn't start failing
 * validation and blocking sends.
 */
export const DEPRECATED_PLACEHOLDERS = ["balanceApplied"] as const;

export type TemplatePlaceholder =
  | (typeof REQUIRED_PLACEHOLDERS)[number]
  | (typeof OPTIONAL_PLACEHOLDERS)[number]
  | (typeof DEPRECATED_PLACEHOLDERS)[number];

const KNOWN_PLACEHOLDERS = new Set<string>([
  ...REQUIRED_PLACEHOLDERS,
  ...OPTIONAL_PLACEHOLDERS,
  ...DEPRECATED_PLACEHOLDERS,
]);

const PLACEHOLDER_PATTERN = /\{([a-zA-Z]+)\}/g;

function extractPlaceholders(text: string): string[] {
  return [...text.matchAll(PLACEHOLDER_PATTERN)].map((match) => match[1]);
}

export type EmailTemplateValidationError = { type: "unknown_placeholder"; placeholder: string };

/**
 * Validates the combined subject + body against the known placeholder list.
 * Unknown placeholders (typos, removed fields) must block save/send per
 * requirement §19.4. There's no requirement that every required placeholder
 * appear in the template — the recommended default template itself omits
 * `{amount}` — "required" vs "optional" is documentation of what's
 * supported, not a presence requirement.
 */
export function validateEmailTemplate(
  subject: string,
  body: string
): { valid: true } | { valid: false; errors: EmailTemplateValidationError[] } {
  const used = new Set(extractPlaceholders(`${subject}\n${body}`));

  const errors: EmailTemplateValidationError[] = [];

  for (const placeholder of used) {
    if (!KNOWN_PLACEHOLDERS.has(placeholder)) {
      errors.push({ type: "unknown_placeholder", placeholder });
    }
  }

  return errors.length > 0 ? { valid: false, errors } : { valid: true };
}

export function formatEmailTemplateError(error: EmailTemplateValidationError): string {
  return formatMessage(messages.unknownPlaceholder, { token: `{${error.placeholder}}` });
}

/** Sample data used to render the admin settings preview — not real payment data. */
export const SAMPLE_PLACEHOLDER_VALUES: Record<TemplatePlaceholder, string> = {
  memberName: messages.memberName,
  amount: "450.00",
  originalAmount: "500.00",
  creditApplied: "50.00",
  carriedDebt: "0.00",
  balanceApplied: "50.00",
  netAmountDue: "450.00",
  collectionTitle: messages.collectionTitle,
  reason: messages.reason,
  dueDate: "31/12/2569",
  paymentUrl: "https://example.com/payments/sample",
  promptPayId: "081-xxx-x789",
  paymentChannels: messages.paymentChannels,
  bankName: messages.bankName,
  bankAccountNumber: "123-4-56789-0",
  bankAccountName: messages.bankAccountName,
  appName: productMessages.shortName,
  cycleName: messages.cycleName,
  studentId: "65000000001",
};

export function renderEmailTemplate(
  subject: string,
  body: string,
  values: Record<string, string> = SAMPLE_PLACEHOLDER_VALUES
): { subject: string; body: string } {
  const replace = (text: string) =>
    text.replace(PLACEHOLDER_PATTERN, (match, name: string) => values[name] ?? match);
  return { subject: replace(subject), body: replace(body) };
}
