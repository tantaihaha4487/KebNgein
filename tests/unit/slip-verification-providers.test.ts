import assert from "node:assert/strict";
import test from "node:test";
import { encryptSlipApiSecret } from "@/lib/slip-verification/crypto";
import {
  EASYSLIP_API_VERSION,
  EASYSLIP_INFO_URL,
  EASYSLIP_VERIFY_URL,
  THUNDER_ME_URL,
  THUNDER_VERIFY_URL,
  testExternalSlipProvider,
} from "@/lib/slip-verification/providers";
import { verifySlipExternally } from "@/lib/slip-verification/verify-slip";

const ENCRYPTION_KEY = "test-slip-api-encryption-key-32-chars!!";
const QR_PAYLOAD = "0041000600000101030040216000A1bC45aBC67895102TH9104ABCD";
const QR_TX = { bankCode: "004", referenceId: "000A1bC45aBC6789" };
const COHORT_SETTINGS = {
  promptPayId: "0812345678",
  promptPayRecipientName: "สมชาย ใจดี",
};

function makeConfig(
  provider: "slipok" | "easyslip" | "thunder" | "custom",
  extra: Record<string, unknown> = {},
) {
  return {
    provider,
    credentialProvider: provider,
    encryptedApiKey: encryptSlipApiSecret("secret-token-1234", ENCRYPTION_KEY),
    slipOkBranchId: "branch-99",
    customEndpointUrl: "https://verify.example.com/slip",
    customAuthHeaderName: "Authorization",
    timeoutMs: 5000,
    ...extra,
  };
}

test("returns null when provider is none, qr_unreadable when QR is missing, and fails open when custom is disabled", async (t) => {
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

  let customFetchCalled = false;
  const customBlocked = await verifySlipExternally({
    settings: makeConfig("custom"),
    rawQrPayload: QR_PAYLOAD,
    qrTransaction: QR_TX,
    expectedAmountSatang: 10_000,
    cohortSettings: COHORT_SETTINGS,
    deps: {
      fetchImpl: async () => {
        customFetchCalled = true;
        return Response.json({});
      },
    },
  });
  assert.equal(customFetchCalled, false);
  assert.equal(customBlocked?.status, "api_error");
  assert.equal(customBlocked?.errorCode, "custom_disabled");
});

test("uses documented SlipOK, EasySlip API v2, and Thunder URLs for both verification and connection tests", async (t) => {
  const prev = process.env.SLIP_API_ENCRYPTION_KEY;
  process.env.SLIP_API_ENCRYPTION_KEY = ENCRYPTION_KEY;
  t.after(() => {
    if (prev === undefined) delete process.env.SLIP_API_ENCRYPTION_KEY;
    else process.env.SLIP_API_ENCRYPTION_KEY = prev;
  });

  assert.equal(EASYSLIP_API_VERSION, "v2");
  assert.equal(EASYSLIP_VERIFY_URL, "https://api.easyslip.com/v2/verify/bank");
  assert.equal(EASYSLIP_INFO_URL, "https://api.easyslip.com/v2/info");

  const calls: Array<{ url: string; method: string; headers: Record<string, string>; body?: string }> = [];

  // 1. SlipOK verify + quota test
  const slipOkRes = await verifySlipExternally({
    settings: makeConfig("slipok"),
    rawQrPayload: QR_PAYLOAD,
    qrTransaction: QR_TX,
    expectedAmountSatang: 15_000,
    cohortSettings: COHORT_SETTINGS,
    deps: {
      fetchImpl: async (input, init) => {
        calls.push({
          url: String(input),
          method: init?.method ?? "GET",
          headers: (init?.headers ?? {}) as Record<string, string>,
          body: typeof init?.body === "string" ? init.body : undefined,
        });
        return Response.json({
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
        });
      },
    },
  });
  assert.equal(slipOkRes?.status, "verified_match");
  assert.equal(calls[0].url, "https://api.slipok.com/api/line/apikey/branch-99");
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].headers["x-authorization"], "secret-token-1234");

  await testExternalSlipProvider(
    { provider: "slipok", apiKey: "secret-token-1234", slipOkBranchId: "branch-99" },
    {
      fetchImpl: async (input, init) => {
        calls.push({ url: String(input), method: init?.method ?? "GET", headers: (init?.headers ?? {}) as Record<string, string> });
        return Response.json({ success: true });
      },
    },
  );
  assert.equal(calls[1].url, "https://api.slipok.com/api/line/apikey/branch-99/quota");
  assert.equal(calls[1].method, "GET");

  // 2. EasySlip API v2 verify + info test
  const easySlipRes = await verifySlipExternally({
    settings: makeConfig("easyslip"),
    rawQrPayload: QR_PAYLOAD,
    qrTransaction: QR_TX,
    expectedAmountSatang: 20_000,
    cohortSettings: COHORT_SETTINGS,
    deps: {
      fetchImpl: async (input, init) => {
        calls.push({
          url: String(input),
          method: init?.method ?? "GET",
          headers: (init?.headers ?? {}) as Record<string, string>,
          body: typeof init?.body === "string" ? init.body : undefined,
        });
        return Response.json({
          success: true,
          data: {
            amountInSlip: 150,
            rawSlip: {
              transRef: "REF-EASY-V2",
              date: "2026-12-03T08:00:00+07:00",
              amount: { amount: 150 },
              sender: { bank: { short: "KBANK" }, account: { name: { th: "ผู้โอน" } } },
              receiver: {
                bank: { short: "SCB" },
                account: { name: { th: "สมชาย ใจดี" }, proxy: { account: "xxx-xxx-5678" } },
              },
            },
          },
        });
      },
    },
  });
  assert.equal(easySlipRes?.status, "verified_mismatch");
  assert.equal(easySlipRes?.amountMatch, "mismatch");
  assert.equal(easySlipRes?.receiverMatch, "match");
  assert.equal(easySlipRes?.transRef, "REF-EASY-V2");
  assert.equal(calls[2].url, "https://api.easyslip.com/v2/verify/bank");
  assert.equal(calls[2].method, "POST");
  assert.equal(calls[2].headers.Authorization, "Bearer secret-token-1234");
  assert.deepEqual(JSON.parse(calls[2].body ?? "{}"), { payload: QR_PAYLOAD });

  const easyTest = await testExternalSlipProvider(
    { provider: "easyslip", apiKey: "secret-token-1234" },
    {
      fetchImpl: async (input, init) => {
        calls.push({ url: String(input), method: init?.method ?? "GET", headers: (init?.headers ?? {}) as Record<string, string> });
        return Response.json({ success: true });
      },
    },
  );
  assert.equal(easyTest.ok, true);
  assert.equal(calls[3].url, "https://api.easyslip.com/v2/info");
  assert.equal(calls[3].method, "GET");

  // 3. Thunder verify + /v1/me test
  const thunderRes = await verifySlipExternally({
    settings: makeConfig("thunder"),
    rawQrPayload: QR_PAYLOAD,
    qrTransaction: QR_TX,
    expectedAmountSatang: 15_000,
    cohortSettings: COHORT_SETTINGS,
    deps: {
      fetchImpl: async (input, init) => {
        calls.push({ url: String(input), method: init?.method ?? "GET", headers: (init?.headers ?? {}) as Record<string, string> });
        return Response.json({
          status: 200,
          data: {
            transRef: "REF-THUNDER-1",
            date: "2026-12-03T08:00:00+07:00",
            amount: { amount: 150 },
            receiver: {
              account: { name: { th: "สมชาย ใจดี" }, bank: { account: "xxx-xxx-5678" } },
            },
          },
        });
      },
    },
  });
  assert.equal(thunderRes?.status, "verified_match");
  assert.equal(calls[4].url, `${THUNDER_VERIFY_URL}?payload=${encodeURIComponent(QR_PAYLOAD)}`);
  assert.equal(calls[4].method, "GET");

  await testExternalSlipProvider(
    { provider: "thunder", apiKey: "secret-token-1234" },
    {
      fetchImpl: async (input, init) => {
        calls.push({ url: String(input), method: init?.method ?? "GET", headers: (init?.headers ?? {}) as Record<string, string> });
        return Response.json({ status: 200 });
      },
    },
  );
  assert.equal(calls[5].url, THUNDER_ME_URL);
});

test("returns verified_inconclusive when provider response lacks receiver or amount evidence", async (t) => {
  const prev = process.env.SLIP_API_ENCRYPTION_KEY;
  process.env.SLIP_API_ENCRYPTION_KEY = ENCRYPTION_KEY;
  t.after(() => {
    if (prev === undefined) delete process.env.SLIP_API_ENCRYPTION_KEY;
    else process.env.SLIP_API_ENCRYPTION_KEY = prev;
  });

  // Receiver missing from provider response -> never green verified_match
  const missingReceiver = await verifySlipExternally({
    settings: makeConfig("easyslip"),
    rawQrPayload: QR_PAYLOAD,
    qrTransaction: QR_TX,
    expectedAmountSatang: 15_000,
    cohortSettings: COHORT_SETTINGS,
    deps: {
      fetchImpl: async () =>
        Response.json({
          success: true,
          data: {
            amountInSlip: 150,
            rawSlip: {
              transRef: "REF-NO-REC",
              date: "2026-12-03T08:00:00+07:00",
              amount: { amount: 150 },
            },
          },
        }),
    },
  });
  assert.equal(missingReceiver?.amountMatch, "match");
  assert.equal(missingReceiver?.receiverMatch, "unavailable");
  assert.equal(missingReceiver?.status, "verified_inconclusive");

  // Both amount and receiver unavailable -> verified_inconclusive
  const missingBoth = await verifySlipExternally({
    settings: makeConfig("easyslip"),
    rawQrPayload: QR_PAYLOAD,
    qrTransaction: QR_TX,
    expectedAmountSatang: 15_000,
    cohortSettings: {},
    deps: {
      fetchImpl: async () =>
        Response.json({
          success: true,
          data: { rawSlip: { transRef: "REF-EMPTY" } },
        }),
    },
  });
  assert.equal(missingBoth?.amountMatch, "unavailable");
  assert.equal(missingBoth?.receiverMatch, "unavailable");
  assert.equal(missingBoth?.status, "verified_inconclusive");
});

test("fails open on timeout, HTTP 429 quota, HTTP 500, credential scope mismatch, and redacts API key", async (t) => {
  const prev = process.env.SLIP_API_ENCRYPTION_KEY;
  process.env.SLIP_API_ENCRYPTION_KEY = ENCRYPTION_KEY;
  t.after(() => {
    if (prev === undefined) delete process.env.SLIP_API_ENCRYPTION_KEY;
    else process.env.SLIP_API_ENCRYPTION_KEY = prev;
  });

  const mismatchScope = await verifySlipExternally({
    settings: makeConfig("slipok", { credentialProvider: "easyslip" }),
    rawQrPayload: QR_PAYLOAD,
    qrTransaction: QR_TX,
    expectedAmountSatang: 10_000,
    cohortSettings: COHORT_SETTINGS,
  });
  assert.equal(mismatchScope?.status, "api_error");
  assert.equal(mismatchScope?.errorCode, "credential_scope_mismatch");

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
});
