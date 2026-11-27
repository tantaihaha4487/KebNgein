import type { SlipVerificationProvider } from "@/lib/slip-verification/types";

export const noneSlipProvider: SlipVerificationProvider = {
  id: "none",
  async verify() {
    return {
      provider: "none",
      status: "skipped",
      verifiedAmountSatang: null,
      verifiedAt: null,
      transTimestamp: null,
      receiverMatched: null,
      amountMatched: null,
      mismatchReasons: [],
      providerRef: null,
      errorMessage: null,
    };
  },
};
