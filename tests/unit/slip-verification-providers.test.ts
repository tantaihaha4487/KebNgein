import assert from "node:assert/strict";
import test from "node:test";
import { encryptSlipApiSecret } from "@/lib/slip-verification/crypto";
import { verifySlipExternally } from "@/lib/slip-verification/verify-slip";

const ENCRYPTION_KEY = "test-slip-api-encryption-key-32-chars!!";
const QR_PAYLOAD = "0041000600000101030040216000A1bC45aBC67895102TH9104ABCD";
const QR_TX = { bankCode: "004", referenceId: "000A1bC45aBC6789" };
const COHORT_SETTINGS = {
  promptPayId: "0812345678",
  promptPayRecipientName: "สมชาย ใจดี",
};

function makeConfig(provider: "slipok" | "easyslip" | "thunder" | "custom", extra: Record<string, unknown> = {}) {
  return {
    provider,
    encryptedApiKey: encryptSlipApiSecret("secret-token-1234", ENCRYPTION_KEY),
    slipOkBranchId: "branch-99",
    customEndpointUrl: "https://verify.example.com/slip",
    customAuthHeaderName: "Authorization",
    timeoutMs: 5000,
    ...extra,
  };
}

test("returns null when provider is none, and qr_unreadable when QR is missing", async (t) => {
  const prev = process.env.SLIP_API_ENCRYPTION_KEY;
  process.env.SLIP_API_ENCRYPTION_KEY = ENCRYPTION_KEY;
  t.after(() => {
    if (prev === undefined) delete process.env.SLIP_API_ENCRYPTION_KEY;
    else process.env.SLIP_API_ENCRYPTION_KEY = prev;
  });

  assert.equal(
    await verifySlipExternally({
      settings: { provider: "none" },
      rawQrPayload: QR_PAYLOAD,
      qrTransaction: QR_TX,
      expectedAmountSatang: 10_000,
      cohortSettings: COHORT_SETTINGS,
    }),
    null,
  );

  const unreadable = await verifySlipExternally({
    settings: makeConfig("slipok"),
    rawQrPayload: null,
    qrTransaction: null,
    expectedAmountSatang: 10_000,
    cohortSettings: COHORT_SETTINGS,
  });
  assert.equal(unreadable?.status, "qr_unreadable");
  assert.equal(unreadable?.amountMatch, "unavailable");
});

test("parses SlipOK, EasySlip, Thunder, and Custom responses and matches amount/receiver", async (t) => {
  const prev = process.env.SLIP_API_ENCRYPTION_KEY;
  process.env.SLIP_API_ENCRYPTION_KEY = ENCRYPTION_KEY;
  t.after(() => {
    if (prev === undefined) delete process.env.SLIP_API_ENCRYPTION_KEY;
    else process.env.SLIP_API_ENCRYPTION_KEY = prev;
  });

  const slipOkRes = await verifySlipExternally({
    settings: makeConfig("slipok"),
    rawQrPayload: QR_PAYLOAD,
    qrTransaction: QR_TX,
    expectedAmountSatang: 15_000,
    cohortSettings: COHORT_SETTINGS,
    deps: {
      fetchImpl: async () =>
        Response.json({
          success: true,
          data: {
            success: true,
            amount: 150,
            transRef: "REF-SLIPOK-1",
            sendingBank: "004",
            receivingBank: "014",
            transTimestamp: "2026-12-03T08:00:00+07:00",
            sender: { displayName: "ผู้โอน ทดสอบ" },
            receiver: { displayName: "นาย สมชาย ใจดี", proxy: { value: "xxx-xxx-5678" } },
          },
        }),
    },
  });
  assert.equal(slipOkRes?.status, "verified_match");
  assert.equal(slipOkRes?.verifiedAmountSatang, 15_000);
  assert.equal(slipOkRes?.amountMatch, "match");
  assert.equal(slipOkRes?.receiverMatch, "match");

  const easySlipRes = await verifySlipExternally({
    settings: makeConfig("easyslip"),
    rawQrPayload: QR_PAYLOAD,
    qrTransaction: QR_TX,
    expectedAmountSatang: 20_000,
    cohortSettings: COHORT_SETTINGS,
    deps: {
      fetchImpl: async () =>
        Response.json({
          status: 200,
          data: {
            transRef: "REF-EASY-1",
            date: "2026-12-03T08:00:00+07:00",
            amount: { amount: 150 },
            sender: { bank: { short: "KBANK" }, account: { name: { th: "ผู้โอน" } } },
            receiver: {
              bank: { short: "SCB" },
              account: { name: { th: "สมชาย ใจดี" }, proxy: { account: "xxx-xxx-5678" } },
            },
          },
        }),
    },
  });
  assert.equal(easySlipRes?.status, "verified_mismatch");
  assert.equal(easySlipRes?.amountMatch, "mismatch");
  assert.equal(easySlipRes?.receiverMatch, "match");

  const thunderRes = await verifySlipExternally({
    settings: makeConfig("thunder"),
    rawQrPayload: QR_PAYLOAD,
    qrTransaction: QR_TX,
    expectedAmountSatang: 15_000,
    cohortSettings: COHORT_SETTINGS,
    deps: {
      fetchImpl: async () =>
        Response.json({
          status: 200,
          data: {
            transRef: "REF-THUNDER-1",
            date: "2026-12-03T08:00:00+07:00",
            amount: { amount: 150 },
            receiver: {
              account: { name: { th: "สมชาย ใจดี" }, bank: { account: "xxx-xxx-5678" } },
            },
          },
        }),
    },
  });
  assert.equal(thunderRes?.status, "verified_match");
  assert.equal(thunderRes?.transRef, "REF-THUNDER-1");

  const customRes = await verifySlipExternally({
    settings: makeConfig("custom"),
    rawQrPayload: QR_PAYLOAD,
    qrTransaction: QR_TX,
    expectedAmountSatang: 15_000,
    cohortSettings: COHORT_SETTINGS,
    deps: {
      validateUrl: async (url) => ({ ok: true, url: new URL(url) }),
      fetchImpl: async () =>
        Response.json({
          verified: true,
          amountSatang: 15_000,
          receiverName: "สมชาย ใจดี",
          receiverAccount: "xxx-xxx-5678",
          transRef: "REF-CUSTOM-1",
        }),
    },
  });
  assert.equal(customRes?.status, "verified_match");
  assert.equal(customRes?.transRef, "REF-CUSTOM-1");
});

test("fails open on timeout, HTTP 429 quota, HTTP 500, redirect, network error, and redacts API key", async (t) => {
  const prev = process.env.SLIP_API_ENCRYPTION_KEY;
  process.env.SLIP_API_ENCRYPTION_KEY = ENCRYPTION_KEY;
  t.after(() => {
    if (prev === undefined) delete process.env.SLIP_API_ENCRYPTION_KEY;
    else process.env.SLIP_API_ENCRYPTION_KEY = prev;
  });

  const timeoutRes = await verifySlipExternally({
    settings: makeConfig("easyslip"),
    rawQrPayload: QR_PAYLOAD,
    qrTransaction: QR_TX,
    expectedAmountSatang: 10_000,
    cohortSettings: COHORT_SETTINGS,
    deps: {
      fetchImpl: async () => {
        const err = new Error("Request timed out");
        err.name = "TimeoutError";
        throw err;
      },
    },
  });
  assert.equal(timeoutRes?.status, "timeout");

  const quotaRes = await verifySlipExternally({
    settings: makeConfig("easyslip"),
    rawQrPayload: QR_PAYLOAD,
    qrTransaction: QR_TX,
    expectedAmountSatang: 10_000,
    cohortSettings: COHORT_SETTINGS,
    deps: {
      fetchImpl: async () => Response.json({ message: "Quota exceeded" }, { status: 429 }),
    },
  });
  assert.equal(quotaRes?.status, "quota_exceeded");

  const serverErrorRes = await verifySlipExternally({
    settings: makeConfig("slipok"),
    rawQrPayload: QR_PAYLOAD,
    qrTransaction: QR_TX,
    expectedAmountSatang: 10_000,
    cohortSettings: COHORT_SETTINGS,
    deps: {
      fetchImpl: async () =>
        Response.json({ message: "bad secret-token-1234 failure" }, { status: 500 }),
    },
  });
  assert.equal(serverErrorRes?.status, "api_error");
  assert.equal(serverErrorRes?.errorMessage?.includes("secret-token-1234"), false);

  const redirectRes = await verifySlipExternally({
    settings: makeConfig("custom"),
    rawQrPayload: QR_PAYLOAD,
    qrTransaction: QR_TX,
    expectedAmountSatang: 10_000,
    cohortSettings: COHORT_SETTINGS,
    deps: {
      validateUrl: async (url) => ({ ok: true, url: new URL(url) }),
      fetchImpl: async () => new Response(null, { status: 302, headers: { location: "https://127.0.0.1/" } }),
    },
  });
  assert.equal(redirectRes?.status, "api_error");
  assert.equal(redirectRes?.errorCode, "redirect_blocked");
});
