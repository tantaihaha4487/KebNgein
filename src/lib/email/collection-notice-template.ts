import { emailRenderNotificationMessages as messages } from "@/i18n/messages/th/email/email";
import { renderEmailTemplate } from "@/lib/email/template";
import {
  BANK_ACCOUNT_NUMBER_MAX_DIGITS,
  formatBankAccountNumber,
  formatPaymentChannelsText,
  hasConfiguredBankAccount,
  maskBankAccountNumber,
  normalizeBankAccountNumber,
} from "@/lib/validation/bank-account";
import { maskPromptPayId, normalizePromptPayId } from "@/lib/validation/promptpay-id";

export type CollectionNoticeDestinations = {
  promptPayId?: string | null;
  bankAccountNumber?: string | null;
};

export type CollectionNoticePaymentChannels = {
  promptPayId: string;
  promptPayRecipientName?: string;
  promptPayEnabled?: boolean;
  bankTransferEnabled?: boolean;
  bankName?: string;
  bankAccountNumber?: string;
  bankAccountName?: string;
};

type CollectionNoticeTemplate = { subject: string; body: string };

function destinationPattern(number: string): RegExp {
  const hasInternationalPrefix = number.startsWith("+");
  const digits = hasInternationalPrefix ? number.slice(1) : number;
  const formatted = digits.split("").join("[\\p{Zs}\\t\\p{Pd}\\u2212]*");
  const dashWithSpaces = "[\\p{Zs}\\t]*[\\p{Pd}\\u2212][\\p{Zs}\\t]*";
  // A dash that connects another digit group makes this a longer number.
  return new RegExp(
    `(?<![0-9]|[0-9]${dashWithSpaces})${hasInternationalPrefix ? "\\+" : ""}${formatted}(?![0-9]|${dashWithSpaces}[0-9])`,
    "gu",
  );
}

function promptPayNumberVariants(digits: string): string[] {
  if (!/^0[0-9]{9}$/.test(digits)) return [digits];
  const international = `66${digits.slice(1)}`;
  return [digits, international, `+${international}`];
}

function protectLiteralDestinations(
  template: CollectionNoticeTemplate,
  settings: CollectionNoticePaymentChannels,
  knownDestinations: readonly CollectionNoticeDestinations[],
  preview: boolean,
  useConfirmedDestination: boolean,
) {
  const hasPromptPay = settings.promptPayEnabled !== false && Boolean(settings.promptPayId.trim());
  const hasBank = hasConfiguredBankAccount(settings);
  const allowedNumbers = new Set([
    ...(hasPromptPay ? [normalizePromptPayId(settings.promptPayId)] : []),
    ...(hasBank ? [normalizeBankAccountNumber(settings.bankAccountNumber ?? "")] : []),
  ]);
  const sources = [settings, ...knownDestinations];
  const protectedNumbers = new Map<string, string>();
  for (const source of sources) {
    // A partial draft can be ordinary copy. A paste longer than the supported
    // destination formats also must not generate an unbounded regular expression.
    const promptPay = normalizePromptPayId(source.promptPayId ?? "");
    const bank = normalizeBankAccountNumber(source.bankAccountNumber ?? "");
    const otherPromptPay = useConfirmedDestination && !allowedNumbers.has(promptPay);
    const otherBank = useConfirmedDestination && !allowedNumbers.has(bank);
    if ((preview || (useConfirmedDestination ? otherPromptPay : !hasPromptPay)) && promptPay.length >= 7 && promptPay.length <= 13) {
      const replacement = preview && !otherPromptPay ? maskPromptPayId(promptPay) : messages.unavailableDestination;
      for (const number of promptPayNumberVariants(promptPay)) {
        protectedNumbers.set(number, replacement);
      }
    }
    if ((preview || (useConfirmedDestination ? otherBank : !hasBank)) && bank.length >= 7 && bank.length <= BANK_ACCOUNT_NUMBER_MAX_DIGITS) {
      protectedNumbers.set(bank, preview && !otherBank ? maskBankAccountNumber(bank) : messages.unavailableDestination);
    }
  }

  let { subject, body } = template;
  for (const [digits, replacement] of [...protectedNumbers].sort(([left], [right]) => right.length - left.length)) {
    const pattern = destinationPattern(digits);
    subject = subject.replaceAll(pattern, replacement);
    body = body.replaceAll(pattern, replacement);
  }
  return { subject, body };
}

function omitUnavailableFieldLines(body: string, fields: Record<string, string>): string {
  return body.split("\n").filter((line) => {
    const field = /^\s*(?:[^:{}\r\n]+:\s*)?\{([a-zA-Z]+)\}\s*$/.exec(line)?.[1];
    return !field || fields[field] !== "";
  }).join("\n");
}

/** Shares substitutions and channel checks with the authorized text-only previews. */
export function renderCollectionNoticeTemplate(
  template: CollectionNoticeTemplate,
  values: Record<string, string>,
  settings: CollectionNoticePaymentChannels,
  {
    preview = false,
    knownDestinations = [],
    useConfirmedDestination = false,
  }: {
    preview?: boolean;
    knownDestinations?: readonly CollectionNoticeDestinations[];
    useConfirmedDestination?: boolean;
  } = {},
) {
  const promptPayId = settings.promptPayEnabled === false ? "" : settings.promptPayId.trim();
  const bankNumber = hasConfiguredBankAccount(settings) ? settings.bankAccountNumber!.trim() : "";
  const channels = {
    promptPayId: preview ? maskPromptPayId(promptPayId) : promptPayId,
    bankName: bankNumber ? settings.bankName!.trim() : "",
    bankAccountNumber: preview ? maskBankAccountNumber(bankNumber) : formatBankAccountNumber(bankNumber),
    bankAccountName: bankNumber ? settings.bankAccountName!.trim() : "",
  };
  const fields = Object.fromEntries(Object.entries(channels).map(([key, value]) => [
    key,
    value || messages.unavailableDestination,
  ]));
  const cleaned = protectLiteralDestinations(template, settings, knownDestinations, preview, useConfirmedDestination);
  const rendered = renderEmailTemplate(cleaned.subject, omitUnavailableFieldLines(cleaned.body, channels), {
    ...values,
    ...fields,
    paymentChannels: formatPaymentChannelsText(settings, { mask: preview }),
  });

  const fallback: string[] = [];
  const prose = rendered.body.replace(/(?:https?:\/\/|www\.)\S+/gi, "");
  const containsNumber = (raw: string[], shown: string) => preview
    ? prose.includes(shown)
    : raw.some((number) => destinationPattern(number).test(prose));
  if (promptPayId) {
    if (!containsNumber(promptPayNumberVariants(normalizePromptPayId(promptPayId)), channels.promptPayId)) {
      fallback.push(formatPaymentChannelsText({ ...settings, bankTransferEnabled: false }, { mask: preview }));
    } else {
      const recipient = settings.promptPayRecipientName?.trim();
      if (recipient && !prose.includes(recipient)) {
        fallback.push(`${messages.promptPayRecipientLabel} ${recipient}`);
      }
    }
  }
  if (bankNumber) {
    if (!containsNumber([normalizeBankAccountNumber(bankNumber)], channels.bankAccountNumber)) {
      fallback.push(formatPaymentChannelsText({ ...settings, promptPayEnabled: false }, { mask: preview }));
    } else {
      if (!prose.includes(channels.bankName)) {
        fallback.push(`${messages.bankNameLabel}: ${channels.bankName}`);
      }
      if (!prose.includes(channels.bankAccountName)) {
        fallback.push(`${messages.bankAccountNameLabel}: ${channels.bankAccountName}`);
      }
    }
  }

  return {
    ...rendered,
    channels,
    text: fallback.length > 0 ? [rendered.body.trimEnd(), fallback.join("\n")].filter(Boolean).join("\n\n") : rendered.body,
  };
}
