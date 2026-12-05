import { formatMessage } from "@/i18n/format-message";
import { validationBankAccountMessages as messages } from "@/i18n/messages/th/errors/validation";
import { maskPromptPayId } from "@/lib/validation/promptpay-id";

export const BANK_NAME_MAX_LENGTH = 100;
export const BANK_ACCOUNT_NAME_MAX_LENGTH = 100;
export const BANK_ACCOUNT_NUMBER_MIN_DIGITS = 9;
export const BANK_ACCOUNT_NUMBER_MAX_DIGITS = 15;
export const OTHER_BANK_OPTION = "__other__";

export const THAI_BANK_LABELS = messages.thaiBanks;
export type ThaiBankCode = keyof typeof THAI_BANK_LABELS;
export const THAI_BANK_CODES = Object.keys(THAI_BANK_LABELS) as ThaiBankCode[];
export const THAI_BANKS: readonly string[] = Object.values(THAI_BANK_LABELS);

export const THAI_BANK_LOGO_COLORS: Record<ThaiBankCode, string> = {
  kbank: "#138f2d",
  scb: "#4e2e7f",
  ktb: "#1ba5e1",
  bbl: "#1e4598",
  bay: "#fec43b",
  ttb: "#0050a8",
  gsb: "#eb198d",
  baac: "#4b9b1d",
  uob: "#0b3979",
  cimb: "#7e2f36",
  kk: "#199cc5",
  tisco: "#12549f",
  lhb: "#6d6e71",
  ghb: "#f57d23",
  ibank: "#184615",
  tcrb: "#0a4ab3",
};

export function getThaiBankCode(bankName: string): ThaiBankCode | undefined {
  const label = bankName.trim();
  return THAI_BANK_CODES.find((code) => THAI_BANK_LABELS[code] === label);
}

export type BankAccountSettingsValue = {
  bankName: string;
  bankAccountNumber: string;
  bankAccountName: string;
};

export type BankAccountFieldErrors = {
  bankName?: string;
  bankAccountNumber?: string;
  bankAccountName?: string;
};

export type BankAccountValidationResult =
  | { valid: true; configured: boolean; value: BankAccountSettingsValue }
  | { valid: false; error: string; fieldErrors: BankAccountFieldErrors };

/** Extracts digits for formatting or masking. Validate the original input before saving it. */
export function normalizeBankAccountNumber(raw: string): string {
  return raw.replace(/[^0-9]/g, "");
}

/**
 * Masks the middle digits for confirmation previews and audit logs while
 * keeping enough leading/trailing digits for admins to recognize the account.
 */
export function maskBankAccountNumber(raw: string): string {
  const value = normalizeBankAccountNumber(raw);
  const keepStart = 3;
  const keepEnd = 4;
  if (value.length <= keepStart + keepEnd) return "•".repeat(value.length);
  return `${value.slice(0, keepStart)}${"•".repeat(value.length - keepStart - keepEnd)}${value.slice(value.length - keepEnd)}`;
}

/** Formats common Thai bank account lengths for display only (copy always uses raw digits). */
export function formatBankAccountNumber(raw: string): string {
  const value = normalizeBankAccountNumber(raw);
  if (value.length === 10) {
    return `${value.slice(0, 3)}-${value.slice(3, 4)}-${value.slice(4, 9)}-${value.slice(9)}`;
  }
  if (value.length === 12) {
    return `${value.slice(0, 4)}-${value.slice(4, 8)}-${value.slice(8)}`;
  }
  return value;
}

export function validateBankAccountSettings(input: {
  bankName?: unknown;
  bankAccountNumber?: unknown;
  bankAccountName?: unknown;
}): BankAccountValidationResult {
  const rawBankName = input.bankName ?? "";
  const rawAccountNumber = input.bankAccountNumber ?? "";
  const rawAccountName = input.bankAccountName ?? "";

  if (
    typeof rawBankName !== "string" ||
    typeof rawAccountNumber !== "string" ||
    typeof rawAccountName !== "string"
  ) {
    return {
      valid: false,
      error: messages.typeError,
      fieldErrors: { bankName: messages.typeError },
    };
  }

  const bankName = rawBankName.trim();
  const bankAccountNumber = normalizeBankAccountNumber(rawAccountNumber);
  const bankAccountName = rawAccountName.trim();

  if (bankName === "" && bankAccountNumber === "" && bankAccountName === "" && rawAccountNumber.trim() === "") {
    return {
      valid: true,
      configured: false,
      value: { bankName: "", bankAccountNumber: "", bankAccountName: "" },
    };
  }

  const fieldErrors: BankAccountFieldErrors = {};

  if (!bankName) {
    fieldErrors.bankName = messages.bankNameRequired;
  } else if (/[\p{Cc}\p{Zl}\p{Zp}]/u.test(bankName)) {
    fieldErrors.bankName = messages.bankNameFormat;
  } else if (bankName.length > BANK_NAME_MAX_LENGTH) {
    fieldErrors.bankName = formatMessage(messages.bankNameMaxLength, {
      maxLength: `${BANK_NAME_MAX_LENGTH}`,
    });
  }

  if (/[^0-9\p{Zs}\t-]/u.test(rawAccountNumber.trim())) {
    fieldErrors.bankAccountNumber = messages.accountNumberFormat;
  } else if (
    bankAccountNumber.length < BANK_ACCOUNT_NUMBER_MIN_DIGITS ||
    bankAccountNumber.length > BANK_ACCOUNT_NUMBER_MAX_DIGITS
  ) {
    fieldErrors.bankAccountNumber = formatMessage(messages.accountNumberDigits, {
      min: `${BANK_ACCOUNT_NUMBER_MIN_DIGITS}`,
      max: `${BANK_ACCOUNT_NUMBER_MAX_DIGITS}`,
    });
  }

  if (!bankAccountName) {
    fieldErrors.bankAccountName = messages.accountNameRequired;
  } else if (/[\p{Cc}\p{Zl}\p{Zp}]/u.test(bankAccountName)) {
    fieldErrors.bankAccountName = messages.accountNameFormat;
  } else if (bankAccountName.length > BANK_ACCOUNT_NAME_MAX_LENGTH) {
    fieldErrors.bankAccountName = formatMessage(messages.accountNameMaxLength, {
      maxLength: `${BANK_ACCOUNT_NAME_MAX_LENGTH}`,
    });
  }

  const firstError =
    fieldErrors.bankName ?? fieldErrors.bankAccountNumber ?? fieldErrors.bankAccountName;
  if (firstError) {
    return { valid: false, error: firstError, fieldErrors };
  }

  return {
    valid: true,
    configured: true,
    value: { bankName, bankAccountNumber, bankAccountName },
  };
}

export function hasConfiguredBankAccount(settings: {
  bankTransferEnabled?: boolean;
  bankName?: string | null;
  bankAccountNumber?: string | null;
  bankAccountName?: string | null;
}): boolean {
  if (settings.bankTransferEnabled === false) return false;
  const bank = validateBankAccountSettings(settings);
  return bank.valid && bank.configured;
}

export function hasConfiguredPaymentChannel(settings: {
  promptPayEnabled?: boolean;
  promptPayId?: string | null;
  bankTransferEnabled?: boolean;
  bankName?: string | null;
  bankAccountNumber?: string | null;
  bankAccountName?: string | null;
}): boolean {
  return (settings.promptPayEnabled !== false && Boolean(settings.promptPayId?.trim())) ||
    hasConfiguredBankAccount(settings);
}

export function formatPaymentChannelsText(
  settings: {
    promptPayEnabled?: boolean;
    promptPayId?: string | null;
    promptPayRecipientName?: string | null;
    bankTransferEnabled?: boolean;
    bankName?: string | null;
    bankAccountNumber?: string | null;
    bankAccountName?: string | null;
  },
  options?: { mask?: boolean; emptyFallback?: string }
): string {
  const lines: string[] = [];
  const promptPayId = settings.promptPayEnabled !== false ? settings.promptPayId?.trim() ?? "" : "";
  if (promptPayId) {
    const displayedId = options?.mask ? maskPromptPayId(promptPayId) : promptPayId;
    const recipient = settings.promptPayRecipientName?.trim() ?? "";
    const recipientSuffix = recipient
      ? formatMessage(messages.promptPayRecipientSuffix, { recipientName: recipient })
      : "";
    lines.push(`${formatMessage(messages.promptPayChannelLine, { promptPayId: displayedId })}${recipientSuffix}`);
  }

  if (hasConfiguredBankAccount(settings)) {
    const rawNumber = settings.bankAccountNumber ?? "";
    const displayedNumber = options?.mask
      ? maskBankAccountNumber(rawNumber)
      : formatBankAccountNumber(rawNumber);
    lines.push(
      formatMessage(messages.bankChannelLine, {
        bankName: settings.bankName!.trim(),
        accountNumber: displayedNumber,
        accountName: settings.bankAccountName!.trim(),
      })
    );
  }

  if (lines.length === 0) {
    return options?.emptyFallback ?? messages.noPaymentChannelFallback;
  }

  return lines.join("\n");
}
