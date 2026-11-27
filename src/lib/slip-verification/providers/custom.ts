import { assertSafeOutboundUrl } from "@/lib/slip-verification/ssrf-guard";
import {
  buildErrorResult,
  evaluateSlipMatches,
  parseSatangFromBaht,
  parseTimestamp,
} from "@/lib/slip-verification/providers/shared";
import type { SlipVerificationProvider } from "@/lib/slip-verification/types";

type CustomSlipApiResponse = {
  verified?: boolean;
  notFound?: boolean;
  amountSatang?: number;
  amountBaht?: number | string;
  transTimestamp?: string;
  receiverAccount?: string;
  receiverProxy?: string;
  receiverName?: string;
  providerRef?: string;
  error?: string;
};

export const customSlipProvider: SlipVerificationProvider = {
  id: "custom",
  async verify(input, config) {
    if (!config.customUrl) {
      return buildErrorResult("custom", "error", "ยังไม่ได้ตั้งค่า URL ของ Custom API");
    }

    try {
      const safeUrl = await assertSafeOutboundUrl(config.customUrl);
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (config.apiKey) {
        const headerName = config.customAuthHeader.trim() || "Authorization";
        headers[headerName] =
          headerName.toLowerCase() === "authorization" && !config.apiKey.includes(" ")
            ? `Bearer ${config.apiKey}`
            : config.apiKey;
      }

      const response = await fetch(safeUrl, {
        method: "POST",
        headers,
        body: JSON.stringify({
          qrPayload: input.qrRawPayload,
          sendingBank: input.qrSendingBank,
          transRef: input.qrTransRef,
          expectedAmountSatang: input.expectedAmountSatang,
        }),
        signal: AbortSignal.timeout(config.timeoutMs),
      });

      const payload = (await response.json().catch(() => null)) as CustomSlipApiResponse | null;
      if (!response.ok || !payload) {
        const isNotFound = response.status === 404 || payload?.notFound === true;
        return buildErrorResult(
          "custom",
          isNotFound ? "not_found" : "error",
          payload?.error || `Custom API HTTP ${response.status}`
        );
      }

      if (payload.notFound || payload.verified === false) {
        return buildErrorResult(
          "custom",
          payload.notFound ? "not_found" : "error",
          payload.error || "Custom API reported slip invalid"
        );
      }

      const actualAmountSatang =
        typeof payload.amountSatang === "number" && Number.isSafeInteger(payload.amountSatang) && payload.amountSatang > 0
          ? payload.amountSatang
          : parseSatangFromBaht(payload.amountBaht);

      return evaluateSlipMatches({
        provider: "custom",
        expectedAmountSatang: input.expectedAmountSatang,
        expectedPromptPayId: input.expectedPromptPayId,
        expectedRecipientName: input.expectedRecipientName,
        actualAmountSatang,
        transTimestamp: parseTimestamp(payload.transTimestamp),
        actualReceiverAccount: payload.receiverAccount ?? null,
        actualReceiverProxy: payload.receiverProxy ?? null,
        actualReceiverName: payload.receiverName ?? null,
        providerRef: payload.providerRef ?? input.qrTransRef,
      });
    } catch (err) {
      return buildErrorResult("custom", "error", err instanceof Error ? err.message : "Custom API request failed");
    }
  },
};
