import { bahtToSatang } from "@/lib/validation/amount";
import { matchSlipReceiver } from "@/lib/slip-verification/match-receiver";
import type {
  ResolvedSlipApiConfig,
  SlipVerificationInput,
  SlipVerificationProvider,
  SlipVerificationProviderId,
  SlipVerificationResult,
} from "@/lib/slip-verification/types";

export function evaluateSlipMatches(input: {
  provider: SlipVerificationProviderId;
  expectedAmountSatang: number;
  expectedPromptPayId: string;
  expectedRecipientName: string;
  actualAmountSatang: number | null;
  transTimestamp: Date | null;
  actualReceiverAccount?: string | null;
  actualReceiverProxy?: string | null;
  actualReceiverName?: string | null;
  providerRef?: string | null;
}): SlipVerificationResult {
  const mismatchReasons: string[] = [];

  let amountMatched: boolean | null = null;
  if (input.actualAmountSatang !== null && Number.isSafeInteger(input.actualAmountSatang)) {
    amountMatched = input.actualAmountSatang === input.expectedAmountSatang;
    if (!amountMatched) mismatchReasons.push("amount_mismatch");
  }

  const receiverMatched = matchSlipReceiver({
    expectedPromptPayId: input.expectedPromptPayId,
    expectedRecipientName: input.expectedRecipientName,
    actualReceiverAccount: input.actualReceiverAccount,
    actualReceiverProxy: input.actualReceiverProxy,
    actualReceiverName: input.actualReceiverName,
  });
  if (receiverMatched === "mismatch") {
    mismatchReasons.push("receiver_mismatch");
  }

  return {
    provider: input.provider,
    status: mismatchReasons.length > 0 ? "mismatch" : "verified",
    verifiedAmountSatang: input.actualAmountSatang,
    verifiedAt: new Date(),
    transTimestamp: input.transTimestamp,
    receiverMatched,
    amountMatched,
    mismatchReasons,
    providerRef: input.providerRef ?? null,
    errorMessage: null,
  };
}

export function buildErrorResult(
  provider: SlipVerificationProviderId,
  status: "not_found" | "error",
  errorMessage: string
): SlipVerificationResult {
  return {
    provider,
    status,
    verifiedAmountSatang: null,
    verifiedAt: new Date(),
    transTimestamp: null,
    receiverMatched: null,
    amountMatched: null,
    mismatchReasons: [],
    providerRef: null,
    errorMessage: errorMessage.slice(0, 300),
  };
}

export function parseSatangFromBaht(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return bahtToSatang(raw);
  }
  if (typeof raw === "string") {
    const n = Number.parseFloat(raw);
    if (Number.isFinite(n) && n > 0) return bahtToSatang(n);
  }
  return null;
}

export function parseTimestamp(raw: unknown): Date | null {
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

export type FetchProviderContext = {
  input: SlipVerificationInput;
  config: ResolvedSlipApiConfig;
};

export type ProviderFactory = SlipVerificationProvider;
