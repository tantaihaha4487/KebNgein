import type { ReceiverMatchStatus } from "@/lib/slip-verification/types";

function digitsOnly(value: string | null | undefined): string {
  return (value ?? "").replace(/\D+/g, "");
}

function normalizeNameTokens(value: string | null | undefined): string[] {
  return (value ?? "")
    .toLowerCase()
    .replace(/^(นาย|นางสาว|นาง|น\.ส\.|ด\.ช\.|ด\.ญ\.|mr\.?|mrs\.?|ms\.?)\s+/i, "")
    .replace(/[^a-z0-9\u0E00-\u0E7F\s]/gi, " ")
    .split(/\s+/)
    .filter((token) => token.length >= 2);
}

/**
 * Tolerantly matches Thai bank slip receiver fields (which banks often mask like
 * `xxx-x-x1234-x` or omit) against the cohort's configured PromptPay ID / recipient name.
 */
export function matchSlipReceiver(input: {
  expectedPromptPayId: string;
  expectedRecipientName: string;
  actualReceiverAccount?: string | null;
  actualReceiverProxy?: string | null;
  actualReceiverName?: string | null;
}): ReceiverMatchStatus {
  const expectedDigits = digitsOnly(input.expectedPromptPayId);
  const actualAccountDigits = digitsOnly(input.actualReceiverAccount);
  const actualProxyDigits = digitsOnly(input.actualReceiverProxy);

  const hasAccountSignal = actualAccountDigits.length >= 4 || actualProxyDigits.length >= 4;
  let accountMatched: boolean | null = null;

  if (expectedDigits.length >= 4 && hasAccountSignal) {
    const expectedTail4 = expectedDigits.slice(-4);
    const matchesProxy =
      actualProxyDigits.length >= 4 &&
      (actualProxyDigits === expectedDigits || actualProxyDigits.endsWith(expectedTail4));
    const matchesAccount =
      actualAccountDigits.length >= 4 &&
      (actualAccountDigits === expectedDigits || actualAccountDigits.endsWith(expectedTail4));
    accountMatched = matchesProxy || matchesAccount;
  }

  const expectedTokens = normalizeNameTokens(input.expectedRecipientName);
  const actualTokens = normalizeNameTokens(input.actualReceiverName);
  let nameMatched: boolean | null = null;
  if (expectedTokens.length > 0 && actualTokens.length > 0) {
    const overlap = expectedTokens.filter((token) =>
      actualTokens.some((actual) => actual.includes(token) || token.includes(actual))
    );
    nameMatched = overlap.length > 0;
  }

  if (accountMatched === true || (accountMatched === null && nameMatched === true)) {
    return "matched";
  }
  if (accountMatched === false || nameMatched === false) {
    return "mismatch";
  }
  return "unknown";
}
