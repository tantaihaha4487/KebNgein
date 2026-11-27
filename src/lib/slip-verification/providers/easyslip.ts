import {
  buildErrorResult,
  evaluateSlipMatches,
  parseSatangFromBaht,
  parseTimestamp,
} from "@/lib/slip-verification/providers/shared";
import type { SlipVerificationProvider } from "@/lib/slip-verification/types";

type EasySlipResponse = {
  status?: number;
  message?: string;
  data?: {
    transRef?: string;
    date?: string;
    amount?: { amount?: number | string };
    receiver?: {
      account?: {
        name?: { th?: string; en?: string };
        bank?: { account?: string };
        proxy?: { account?: string };
      };
    };
  };
};

export const easyslipProvider: SlipVerificationProvider = {
  id: "easyslip",
  async verify(input, config) {
    if (!config.apiKey) {
      return buildErrorResult("easyslip", "error", "ยังไม่ได้ตั้งค่า EasySlip Access Token");
    }

    try {
      const url = `https://developer.easyslip.com/api/v1/verify?payload=${encodeURIComponent(input.qrRawPayload)}`;
      const response = await fetch(url, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${config.apiKey}`,
        },
        signal: AbortSignal.timeout(config.timeoutMs),
      });

      const payload = (await response.json().catch(() => null)) as EasySlipResponse | null;
      if (!response.ok || payload?.status !== 200 || !payload.data) {
        const isNotFound = response.status === 404 || payload?.message === "slip_not_found";
        return buildErrorResult(
          "easyslip",
          isNotFound ? "not_found" : "error",
          payload?.message || `EasySlip HTTP ${response.status}`
        );
      }

      const data = payload.data;
      const receiverAccount = data.receiver?.account;
      const receiverName = receiverAccount?.name?.th ?? receiverAccount?.name?.en ?? null;
      return evaluateSlipMatches({
        provider: "easyslip",
        expectedAmountSatang: input.expectedAmountSatang,
        expectedPromptPayId: input.expectedPromptPayId,
        expectedRecipientName: input.expectedRecipientName,
        actualAmountSatang: parseSatangFromBaht(data.amount?.amount),
        transTimestamp: parseTimestamp(data.date),
        actualReceiverAccount: receiverAccount?.bank?.account ?? null,
        actualReceiverProxy: receiverAccount?.proxy?.account ?? null,
        actualReceiverName: receiverName,
        providerRef: data.transRef ?? input.qrTransRef,
      });
    } catch (err) {
      return buildErrorResult("easyslip", "error", err instanceof Error ? err.message : "EasySlip request failed");
    }
  },
};
