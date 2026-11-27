import {
  buildErrorResult,
  evaluateSlipMatches,
  parseSatangFromBaht,
  parseTimestamp,
} from "@/lib/slip-verification/providers/shared";
import type { SlipVerificationProvider } from "@/lib/slip-verification/types";

type SlipOkResponse = {
  success?: boolean;
  code?: number;
  message?: string;
  data?: {
    transRef?: string;
    transDate?: string;
    transTime?: string;
    transTimestamp?: string;
    amount?: number | string;
    receiver?: {
      displayName?: string;
      name?: string;
      proxy?: { value?: string };
      account?: { value?: string };
    };
  };
};

export const slipokProvider: SlipVerificationProvider = {
  id: "slipok",
  async verify(input, config) {
    if (!config.branchId || !config.apiKey) {
      return buildErrorResult("slipok", "error", "ยังไม่ได้ตั้งค่า SlipOK Branch ID หรือ API Key");
    }

    try {
      const url = `https://api.slipok.com/api/line/apikey/${encodeURIComponent(config.branchId)}`;
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-authorization": config.apiKey,
        },
        body: JSON.stringify({ data: input.qrRawPayload, log: true }),
        signal: AbortSignal.timeout(config.timeoutMs),
      });

      const payload = (await response.json().catch(() => null)) as SlipOkResponse | null;
      if (!response.ok || !payload?.success || !payload.data) {
        const msg = payload?.message || `SlipOK HTTP ${response.status}`;
        // SlipOK code 1007/1008/1010/1012/1013/1014 -> invalid or not found slip; 1001/1002/1003/401/429 -> quota/auth/service error
        const notFoundCodes = new Set([1007, 1008, 1010, 1012, 1013, 1014]);
        const isNotFound = payload?.code !== undefined && notFoundCodes.has(payload.code);
        return buildErrorResult("slipok", isNotFound ? "not_found" : "error", msg);
      }

      const data = payload.data;
      return evaluateSlipMatches({
        provider: "slipok",
        expectedAmountSatang: input.expectedAmountSatang,
        expectedPromptPayId: input.expectedPromptPayId,
        expectedRecipientName: input.expectedRecipientName,
        actualAmountSatang: parseSatangFromBaht(data.amount),
        transTimestamp: parseTimestamp(data.transTimestamp),
        actualReceiverAccount: data.receiver?.account?.value ?? null,
        actualReceiverProxy: data.receiver?.proxy?.value ?? null,
        actualReceiverName: data.receiver?.displayName ?? data.receiver?.name ?? null,
        providerRef: data.transRef ?? input.qrTransRef,
      });
    } catch (err) {
      return buildErrorResult("slipok", "error", err instanceof Error ? err.message : "SlipOK request failed");
    }
  },
};
