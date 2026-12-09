import { detectPromptPayIdType } from "@/lib/validation/promptpay-id";
import type { FieldMatchStatus } from "./types";

export function compareVerifiedAmount(
  verifiedAmountSatang: number | null | undefined,
  expectedAmountSatang: number,
): FieldMatchStatus {
  if (verifiedAmountSatang == null || !Number.isFinite(verifiedAmountSatang)) {
    return "unavailable";
  }
  return verifiedAmountSatang === expectedAmountSatang ? "match" : "mismatch";
}

function normalizeDigits(value: string | null | undefined): string {
  return (value ?? "").replace(/\D/g, "");
}

function normalizeMaskedAccountPattern(value: string | null | undefined): string {
  return (value ?? "")
    .toLowerCase()
    .replace(/\*/g, "x")
    .replace(/[^0-9x]/g, "");
}

function matchesWildcardAt(pattern: string, expected: string, offset: number): boolean {
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch !== "x" && ch !== expected[offset + i]) {
      return false;
    }
  }
  return true;
}

function matchesMaskedPattern(pattern: string, expected: string): boolean {
  if (pattern.length === expected.length) {
    return matchesWildcardAt(pattern, expected, 0);
  }
  if (pattern.length < expected.length) {
    if (!pattern.includes("x")) {
      return expected.endsWith(pattern) || expected.includes(pattern);
    }
    return matchesWildcardAt(pattern, expected, expected.length - pattern.length);
  }
  return false;
}

const THAI_PROMPTPAY_MOBILE_COUNTRY_PATTERN_RE = /^66[0-9x]{9}$/;

type ExpectedAccount = {
  digits: string;
  isPromptPayMobile: boolean;
};

function countVisibleDigits(pattern: string): number {
  return pattern.replace(/x/g, "").length;
}

function matchesAccountDigits(
  verifiedAccount: string | null | undefined,
  expectedAccounts: ExpectedAccount[],
): FieldMatchStatus {
  if (expectedAccounts.length === 0) return "unavailable";
  const pattern = normalizeMaskedAccountPattern(verifiedAccount);
  if (countVisibleDigits(pattern) < 4) return "unavailable";

  let insufficientMobileEvidence = false;
  for (const expected of expectedAccounts) {
    if (matchesMaskedPattern(pattern, expected.digits)) {
      return "match";
    }
    // Support full-length Thai 66-prefixed PromptPay mobile numbers when configured as 0xxxxxxxxx.
    if (expected.isPromptPayMobile && THAI_PROMPTPAY_MOBILE_COUNTRY_PATTERN_RE.test(pattern)) {
      const subscriberPattern = pattern.slice(2);
      if (matchesMaskedPattern(`0${subscriberPattern}`, expected.digits)) {
        if (countVisibleDigits(subscriberPattern) < 4) {
          insufficientMobileEvidence = true;
          continue;
        }
        return "match";
      }
    }
  }
  return insufficientMobileEvidence ? "unavailable" : "mismatch";
}

const THAI_SCRIPT_RE = /[\u0E00-\u0E7F]/;
const LATIN_SCRIPT_RE = /[a-z]/i;
const TITLE_PREFIX_RE = /^(?:นางสาว|น\.ส\.|นาย|นาง|ด\.ช\.|ด\.ญ\.|mr\.?|mrs\.?|ms\.?|miss)\s*/gi;

function normalizeRecipientName(raw: string | null | undefined): string {
  if (!raw) return "";
  let value = raw.trim().toLowerCase();
  // Strip repeated prefixes if multiple appear.
  for (let i = 0; i < 2; i++) {
    value = value.replace(TITLE_PREFIX_RE, "");
  }
  return value
    .replace(/[.,\-_/()[\]{}'"`]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function hasIncompatibleScripts(a: string, b: string): boolean {
  const aThai = THAI_SCRIPT_RE.test(a);
  const bThai = THAI_SCRIPT_RE.test(b);
  const aLatin = LATIN_SCRIPT_RE.test(a);
  const bLatin = LATIN_SCRIPT_RE.test(b);
  return (aThai && !aLatin && bLatin && !bThai) || (bThai && !bLatin && aLatin && !aThai);
}

function namesMatch(verifiedName: string, expectedName: string): boolean | null {
  if (hasIncompatibleScripts(verifiedName, expectedName)) {
    return null;
  }
  if (verifiedName === expectedName) return true;
  const shorterLen = Math.min(verifiedName.length, expectedName.length);
  if (shorterLen >= 4 && (verifiedName.includes(expectedName) || expectedName.includes(verifiedName))) {
    return true;
  }
  const vTokens = verifiedName.split(" ").filter(Boolean);
  const eTokens = expectedName.split(" ").filter(Boolean);
  if (vTokens.length >= 2 && eTokens.length >= 2) {
    const firstMatches = vTokens[0].length >= 2 && vTokens[0] === eTokens[0];
    const lastV = vTokens[vTokens.length - 1];
    const lastE = eTokens[eTokens.length - 1];
    const lastPrefixMatches =
      lastV.length >= 1 &&
      lastE.length >= 1 &&
      (lastV.startsWith(lastE) || lastE.startsWith(lastV));
    if (firstMatches && lastPrefixMatches) return true;
  }
  return false;
}

function matchesRecipientName(
  verifiedNameRaw: string | null | undefined,
  expectedNamesRaw: string[],
): FieldMatchStatus {
  const verified = normalizeRecipientName(verifiedNameRaw);
  if (!verified) return "unavailable";
  const expectedNames = expectedNamesRaw.map(normalizeRecipientName).filter(Boolean);
  if (expectedNames.length === 0) return "unavailable";

  let comparableCount = 0;
  for (const expected of expectedNames) {
    const matched = namesMatch(verified, expected);
    if (matched === true) return "match";
    if (matched === false) comparableCount++;
  }
  return comparableCount > 0 ? "mismatch" : "unavailable";
}

export type ExpectedReceiverSettings = {
  promptPayId?: string | null;
  promptPayRecipientName?: string | null;
  bankAccountNumber?: string | null;
  bankAccountName?: string | null;
};

export function compareVerifiedReceiver(
  verified: { receiverAccount?: string | null; receiverName?: string | null },
  expected: ExpectedReceiverSettings,
): FieldMatchStatus {
  const promptPayDigits = normalizeDigits(expected.promptPayId);
  const bankAccountDigits = normalizeDigits(expected.bankAccountNumber);
  const expectedAccounts: ExpectedAccount[] = [
    ...(promptPayDigits.length >= 4
      ? [
          {
            digits: promptPayDigits,
            isPromptPayMobile: detectPromptPayIdType(promptPayDigits) === "mobile",
          },
        ]
      : []),
    ...(bankAccountDigits.length >= 4
      ? [{ digits: bankAccountDigits, isPromptPayMobile: false }]
      : []),
  ];

  const expectedNames = [
    expected.promptPayRecipientName ?? "",
    expected.bankAccountName ?? "",
  ].filter((name) => name.trim() !== "");

  const accountStatus = matchesAccountDigits(verified.receiverAccount, expectedAccounts);
  const nameStatus = matchesRecipientName(verified.receiverName, expectedNames);

  if (accountStatus === "mismatch" || nameStatus === "mismatch") {
    return "mismatch";
  }
  if (accountStatus === "match" || nameStatus === "match") {
    return "match";
  }
  return "unavailable";
}

export function deriveVerificationStatus(
  amountMatch: FieldMatchStatus,
  receiverMatch: FieldMatchStatus,
): "verified_match" | "verified_inconclusive" | "verified_mismatch" {
  if (amountMatch === "mismatch" || receiverMatch === "mismatch") {
    return "verified_mismatch";
  }
  if (amountMatch === "match" && receiverMatch === "match") {
    return "verified_match";
  }
  return "verified_inconclusive";
}
