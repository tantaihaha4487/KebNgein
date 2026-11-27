import { afterEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { matchSlipReceiver } from "@/lib/slip-verification/match-receiver";
import { validateExternalApiUrl } from "@/lib/slip-verification/ssrf-guard";
import { noneSlipProvider } from "@/lib/slip-verification/providers/none";
import { slipokProvider } from "@/lib/slip-verification/providers/slipok";
import { easyslipProvider } from "@/lib/slip-verification/providers/easyslip";
import { customSlipProvider } from "@/lib/slip-verification/providers/custom";
import type { ResolvedSlipApiConfig, SlipVerificationInput } from "@/lib/slip-verification/types";

const baseInput: SlipVerificationInput = {
  qrRawPayload: "00460006000001010300402142026112600015102TH6304ABCD",
  qrSendingBank: "004",
  qrTransRef: "202611260001",
  expectedAmountSatang: 15000,
  expectedPromptPayId: "0812345678",
  expectedRecipientName: "นายสมชาย ใจดี",
};

const baseConfig: ResolvedSlipApiConfig = {
  enabled: true,
  provider: "slipok",
  policy: "assist_fail_open",
  autoApproveExactMatch: false,
  timeoutMs: 5000,
  branchId: "branch-1",
  customUrl: "",
  customAuthHeader: "Authorization",
  apiKey: "secret-key",
  source: "database",
};

describe("matchSlipReceiver", () => {
  test("matches masked PromptPay/account last 4 digits", () => {
    assert.equal(
      matchSlipReceiver({
        expectedPromptPayId: "081-234-5678",
        expectedRecipientName: "สมชาย ใจดี",
        actualReceiverProxy: "xxx-xxx-5678",
      }),
      "matched"
    );
  });

  test("returns mismatch when trailing digits differ", () => {
    assert.equal(
      matchSlipReceiver({
        expectedPromptPayId: "0812345678",
        expectedRecipientName: "สมชาย ใจดี",
        actualReceiverProxy: "xxx-xxx-9999",
      }),
      "mismatch"
    );
  });

  test("returns unknown when bank omits receiver details", () => {
    assert.equal(
      matchSlipReceiver({
        expectedPromptPayId: "0812345678",
        expectedRecipientName: "สมชาย ใจดี",
      }),
      "unknown"
    );
  });
});

describe("validateExternalApiUrl (SSRF guard)", () => {
  test("accepts valid https URL", () => {
    const res = validateExternalApiUrl("https://api.example.com/verify");
    assert.equal(res.ok, true);
  });

  test("rejects non-HTTPS, localhost, and private IPs", () => {
    assert.equal(validateExternalApiUrl("http://api.example.com/verify").ok, false);
    assert.equal(validateExternalApiUrl("https://localhost/verify").ok, false);
    assert.equal(validateExternalApiUrl("https://127.0.0.1/verify").ok, false);
    assert.equal(validateExternalApiUrl("https://169.254.169.254/latest/meta-data").ok, false);
    assert.equal(validateExternalApiUrl("https://192.168.1.10/verify").ok, false);
  });
});

describe("slip verification providers", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  test("none provider returns skipped", async () => {
    const res = await noneSlipProvider.verify(baseInput, { ...baseConfig, provider: "none", enabled: false });
    assert.equal(res.status, "skipped");
  });

  test("slipok provider normalizes verified match", async () => {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          success: true,
          data: {
            transRef: "202611260001",
            amount: 150,
            transTimestamp: "2026-11-26T12:00:00+07:00",
            receiver: {
              displayName: "สมชาย ใจดี",
              proxy: { value: "xxx-xxx-5678" },
            },
          },
        }),
        { status: 200 }
      )) as typeof fetch;

    const res = await slipokProvider.verify(baseInput, baseConfig);
    assert.equal(res.status, "verified");
    assert.equal(res.verifiedAmountSatang, 15000);
    assert.equal(res.amountMatched, true);
    assert.equal(res.receiverMatched, "matched");
  });

  test("easyslip provider detects amount mismatch", async () => {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          status: 200,
          data: {
            transRef: "202611260001",
            amount: { amount: 100 },
            receiver: { account: { proxy: { account: "xxx-xxx-5678" } } },
          },
        }),
        { status: 200 }
      )) as typeof fetch;

    const res = await easyslipProvider.verify(baseInput, { ...baseConfig, provider: "easyslip" });
    assert.equal(res.status, "mismatch");
    assert.ok(res.mismatchReasons.includes("amount_mismatch"));
  });

  test("custom provider fails closed on private URL", async () => {
    const res = await customSlipProvider.verify(baseInput, {
      ...baseConfig,
      provider: "custom",
      customUrl: "https://127.0.0.1/internal",
    });
    assert.equal(res.status, "error");
  });
});
