import assert from "node:assert/strict";
import test, { after, before, beforeEach } from "node:test";
import mongoose from "mongoose";
import {
  createSlipVerificationSettingsGet,
  createSlipVerificationSettingsPatch,
} from "@/app/api/admin/system/settings/slip-verification/handler";
import { createSlipVerificationTestPost } from "@/app/api/admin/system/settings/slip-verification/test/handler";
import { createAdminVerifySlipPost } from "@/app/api/admin/[cohort]/payments/[paymentId]/verify-slip/handler";
import { createMemberSlipPost } from "@/app/api/member/payments/[paymentId]/slip/handler";
import { AuthorizationError } from "@/lib/auth/session";
import {
  APP_SETTINGS_ID,
  AppSettingsModel,
  AuditLogModel,
  CohortGroupModel,
  CollectionModel,
  PaymentModel,
  SlipSubmissionModel,
  UserModel,
} from "@/lib/db/models";
import { processPendingExternalVerifications } from "@/lib/slip-verification/process-queue";
import { makeSlipQrImage } from "../setup/slip-qr-fixture";
import { clearCollections, connectTestDb, disconnectTestDb, TEST_GROUP_ID } from "../setup/test-db";

const ENCRYPTION_KEY = "unit-test-slip-encryption-key-32-bytes!";

before(connectTestDb);
after(disconnectTestDb);
beforeEach(async () => {
  await clearCollections(
    "appsettings",
    "auditlogs",
    "collections",
    "payments",
    "slipsubmissions",
    "users",
    "notificationjobs",
  );
  const db = mongoose.connection.db!;
  await db.collection("slips.files").deleteMany({});
  await db.collection("slips.chunks").deleteMany({});
});

const superAdmin = async () => ({
  id: String(new mongoose.Types.ObjectId()),
  email: "super@ubu.ac.th",
  name: "Super Admin",
  groupId: null,
  role: "admin" as const,
  isGroupAdmin: false,
  isSuperAdmin: true,
  status: "active" as const,
  studentRecordId: null,
});

const denyNonSuper = async () => {
  throw new AuthorizationError("Forbidden", 403);
};

test("non-Super-Admin is rejected with 403 on GET, PATCH, and test POST", async () => {
  const get = createSlipVerificationSettingsGet({ authorize: denyNonSuper });
  const patch = createSlipVerificationSettingsPatch({ authorize: denyNonSuper });
  const testPost = createSlipVerificationTestPost({ authorize: denyNonSuper });

  const res1 = await get(new Request("http://localhost/api/admin/system/settings/slip-verification"));
  const res2 = await patch(
    new Request("http://localhost/api/admin/system/settings/slip-verification", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "none" }),
    }),
  );
  const res3 = await testPost(
    new Request("http://localhost/api/admin/system/settings/slip-verification/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "slipok" }),
    }),
  );

  assert.equal(res1.status, 403);
  assert.equal(res2.status, 403);
  assert.equal(res3.status, 403);
});

test("PATCH & test POST reject custom endpoint, scope credentials to provider, require fresh key on switch, and never leak secrets", async (t) => {
  const prev = process.env.SLIP_API_ENCRYPTION_KEY;
  delete process.env.SLIP_API_ENCRYPTION_KEY;
  t.after(() => {
    if (prev === undefined) delete process.env.SLIP_API_ENCRYPTION_KEY;
    else process.env.SLIP_API_ENCRYPTION_KEY = prev;
  });

  let testFetchCalled = false;
  const get = createSlipVerificationSettingsGet({ authorize: superAdmin });
  const patch = createSlipVerificationSettingsPatch({ authorize: superAdmin });
  const testPost = createSlipVerificationTestPost({
    authorize: superAdmin,
    fetchImpl: async () => {
      testFetchCalled = true;
      return Response.json({ success: true });
    },
  });

  const missingKeyRes = await patch(
    new Request("http://localhost/api/admin/system/settings/slip-verification", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        provider: "easyslip",
        apiKey: "plain-secret-key-9999",
        timeoutMs: 5000,
      }),
    }),
  );
  assert.equal(missingKeyRes.status, 400);

  process.env.SLIP_API_ENCRYPTION_KEY = ENCRYPTION_KEY;

  // Custom provider must be disabled on both PATCH and POST /test
  const customPatchRes = await patch(
    new Request("http://localhost/api/admin/system/settings/slip-verification", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        provider: "custom",
        customEndpointUrl: "https://verify.example.com/slip",
        timeoutMs: 5000,
      }),
    }),
  );
  assert.equal(customPatchRes.status, 400);

  const customTestRes = await testPost(
    new Request("http://localhost/api/admin/system/settings/slip-verification/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        provider: "custom",
        customEndpointUrl: "https://verify.example.com/slip",
        apiKey: "some-key-1234",
      }),
    }),
  );
  assert.equal(customTestRes.status, 400);
  assert.equal(testFetchCalled, false);

  // Save valid EasySlip key
  const saveRes = await patch(
    new Request("http://localhost/api/admin/system/settings/slip-verification", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        provider: "easyslip",
        apiKey: "easyslip-secret-token-7788",
        timeoutMs: 4500,
      }),
    }),
  );
  assert.equal(saveRes.status, 200);
  const saveBody = (await saveRes.json()) as {
    settings: {
      provider: string;
      hasApiKey: boolean;
      apiKeyMask: string;
      credentialProvider: string;
      encryptedApiKey?: string;
    };
  };
  assert.equal(saveBody.settings.provider, "easyslip");
  assert.equal(saveBody.settings.hasApiKey, true);
  assert.equal(saveBody.settings.apiKeyMask, "••••7788");
  assert.equal(saveBody.settings.credentialProvider, "easyslip");
  assert.equal(saveBody.settings.encryptedApiKey, undefined);

  // Switching provider without a fresh key must fail on BOTH Test and Save and never hit fetch
  const switchTestRes = await testPost(
    new Request("http://localhost/api/admin/system/settings/slip-verification/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "thunder", timeoutMs: 5000 }),
    }),
  );
  assert.equal(switchTestRes.status, 400);
  assert.equal(testFetchCalled, false);

  const switchPatchRes = await patch(
    new Request("http://localhost/api/admin/system/settings/slip-verification", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "slipok", slipOkBranchId: "12345", timeoutMs: 5000 }),
    }),
  );
  assert.equal(switchPatchRes.status, 400);

  // Testing same provider without re-entering key reuses scoped credential safely
  const sameProviderTestRes = await testPost(
    new Request("http://localhost/api/admin/system/settings/slip-verification/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "easyslip", timeoutMs: 5000 }),
    }),
  );
  assert.equal(sameProviderTestRes.status, 200);
  assert.equal(testFetchCalled, true);

  const dbDoc = await AppSettingsModel.findById(APP_SETTINGS_ID).lean();
  assert.ok(dbDoc?.slipVerification?.encryptedApiKey);
  assert.notEqual(dbDoc?.slipVerification?.encryptedApiKey, "easyslip-secret-token-7788");

  const getRes = await get(new Request("http://localhost/api/admin/system/settings/slip-verification"));
  assert.equal(getRes.status, 200);
  const getText = await getRes.text();
  assert.equal(getText.includes("easyslip-secret-token-7788"), false);
  assert.equal(getText.includes("encryptedApiKey"), false);

  const audit = await AuditLogModel.findOne({ action: "slip_verification_updated" }).lean();
  assert.ok(audit);
  assert.equal(JSON.stringify(audit).includes("easyslip-secret-token-7788"), false);
});

test("member slip upload returns immediately without calling external API; background worker processes queue with retry and manual reverify clears queue", async (t) => {
  const prev = process.env.SLIP_API_ENCRYPTION_KEY;
  process.env.SLIP_API_ENCRYPTION_KEY = ENCRYPTION_KEY;
  t.after(() => {
    if (prev === undefined) delete process.env.SLIP_API_ENCRYPTION_KEY;
    else process.env.SLIP_API_ENCRYPTION_KEY = prev;
  });

  await CohortGroupModel.updateOne(
    { _id: TEST_GROUP_ID },
    {
      $set: {
        "settings.promptPayId": "0812345678",
        "settings.promptPayRecipientName": "สมชาย ใจดี",
      },
    },
  );

  const patch = createSlipVerificationSettingsPatch({ authorize: superAdmin });
  const setupRes = await patch(
    new Request("http://localhost/api/admin/system/settings/slip-verification", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        provider: "easyslip",
        apiKey: "easyslip-secret-token-1234",
        timeoutMs: 5000,
      }),
    }),
  );
  assert.equal(setupRes.status, 200);

  const studentRecordId = new mongoose.Types.ObjectId();
  const member = await UserModel.create({
    googleId: "ext-slip-member",
    email: "ext-slip-member@ubu.ac.th",
    name: "สมชาย ทดสอบ",
    groupId: TEST_GROUP_ID,
    status: "active",
    studentRecordId,
  });
  const collection = await CollectionModel.create({
    groupId: TEST_GROUP_ID,
    type: "urgent",
    title: "External API fixture",
    amountPerMemberSatang: 10_000,
    dueDate: new Date(),
    status: "active",
  });
  const payment = await PaymentModel.create({
    groupId: TEST_GROUP_ID,
    collectionId: collection._id,
    userId: member._id,
    studentRecordId,
    originalAmountSatang: 10_000,
    netAmountDueSatang: 10_000,
  });

  const qrPng = await makeSlipQrImage("004", "000A1bC45aBC6789");
  const form = new FormData();
  form.set("file", new File([new Uint8Array(qrPng)], "slip.png", { type: "image/png" }));
  form.set("paidAmountBaht", "100");

  // Even if global fetch hangs forever, member upload must NOT invoke it or wait on it
  const originalFetch = globalThis.fetch;
  let globalFetchCalledDuringUpload = false;
  globalThis.fetch = (async () => {
    globalFetchCalledDuringUpload = true;
    throw new Error("Upload must not wait on or call external fetch");
  }) as typeof fetch;

  const memberPost = createMemberSlipPost(async () => ({
    id: String(member._id),
    email: member.email,
    name: member.name,
    groupId: String(TEST_GROUP_ID),
    role: "member",
    isGroupAdmin: false,
    isSuperAdmin: false,
    status: "active",
    studentRecordId: String(studentRecordId),
  }));

  let uploadRes: Response;
  try {
    uploadRes = await memberPost(
      new Request(`http://localhost/api/member/payments/${payment._id}/slip`, {
        method: "POST",
        body: form,
      }),
      { params: Promise.resolve({ paymentId: String(payment._id) }) },
    );
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(uploadRes.status, 200);
  assert.equal(globalFetchCalledDuringUpload, false);

  const updatedPayment = await PaymentModel.findById(payment._id).lean();
  assert.equal(updatedPayment?.status, "pending_review");

  const queuedSlip = await SlipSubmissionModel.findById(updatedPayment?.activeSlipSubmissionId)
    .select("+pendingExternalVerification")
    .lean();
  assert.equal(queuedSlip?.externalVerification?.status, "pending");
  assert.ok(queuedSlip?.pendingExternalVerification?.nextAttemptAt);

  // 1. Background job sees transient timeout -> records timeout + defers with backoff
  const t1 = new Date(Date.now() + 1000);
  const deferredRun = await processPendingExternalVerifications({
    now: t1,
    deps: {
      fetchImpl: async () => {
        const err = new Error("Timed out");
        err.name = "TimeoutError";
        throw err;
      },
    },
  });
  assert.deepEqual(deferredRun, { processed: 0, deferred: 1, skipped: 0 });

  const afterTimeout = await SlipSubmissionModel.findById(queuedSlip?._id)
    .select("+pendingExternalVerification")
    .lean();
  assert.equal(afterTimeout?.externalVerification?.status, "timeout");
  assert.ok(afterTimeout?.pendingExternalVerification);

  // 2. Background job succeeds once due -> settles verified_match and clears outbox, keeping Payment pending_review
  const t2 = new Date(t1.getTime() + 5 * 60_000);
  const successRun = await processPendingExternalVerifications({
    now: t2,
    deps: {
      fetchImpl: async () =>
        Response.json({
          success: true,
          data: {
            amountInSlip: 100,
            rawSlip: {
              transRef: "000A1bC45aBC6789",
              date: "2026-12-03T08:00:00+07:00",
              amount: { amount: 100 },
              receiver: {
                account: { name: { th: "สมชาย ใจดี" }, proxy: { account: "xxx-xxx-5678" } },
              },
            },
          },
        }),
    },
  });
  assert.deepEqual(successRun, { processed: 1, deferred: 0, skipped: 0 });

  const settledSlip = await SlipSubmissionModel.findById(queuedSlip?._id)
    .select("+pendingExternalVerification")
    .lean();
  assert.equal(settledSlip?.externalVerification?.status, "verified_match");
  assert.equal(settledSlip?.pendingExternalVerification, undefined);

  // 3. Manual admin reverify keeps Payment.status pending_review (advisory-only)
  const cohortDoc = await CohortGroupModel.findById(TEST_GROUP_ID).lean();
  const reverify = createAdminVerifySlipPost({
    authorize: async () => ({
      user: {
        id: String(new mongoose.Types.ObjectId()),
        email: "admin@ubu.ac.th",
        name: "Cohort Admin",
        groupId: String(TEST_GROUP_ID),
        role: "admin",
        isGroupAdmin: true,
        isSuperAdmin: false,
        status: "active",
        studentRecordId: String(new mongoose.Types.ObjectId()),
      },
      cohort: cohortDoc!,
      cohortCode: cohortDoc!.cohortCode,
      groupId: String(TEST_GROUP_ID),
    }),
    fetchImpl: async () =>
      Response.json({
        success: true,
        data: {
          amountInSlip: 100,
          rawSlip: {
            transRef: "000A1bC45aBC6789",
            date: "2026-12-03T08:00:00+07:00",
            amount: { amount: 100 },
            // Omit receiver -> must become verified_inconclusive, never green
          },
        },
      }),
  });

  const reverifyRes = await reverify(
    new Request(`http://localhost/api/admin/65/payments/${payment._id}/verify-slip`, { method: "POST" }),
    { params: Promise.resolve({ cohort: "65", paymentId: String(payment._id) }) },
  );
  assert.equal(reverifyRes.status, 200);

  const reverifiedSlip = await SlipSubmissionModel.findById(queuedSlip?._id).lean();
  assert.equal(reverifiedSlip?.externalVerification?.status, "verified_inconclusive");

  const paymentAfterReverify = await PaymentModel.findById(payment._id).lean();
  assert.equal(paymentAfterReverify?.status, "pending_review");
});

test("background worker skips superseded slips without calling external API", async (t) => {
  const prev = process.env.SLIP_API_ENCRYPTION_KEY;
  process.env.SLIP_API_ENCRYPTION_KEY = ENCRYPTION_KEY;
  t.after(() => {
    if (prev === undefined) delete process.env.SLIP_API_ENCRYPTION_KEY;
    else process.env.SLIP_API_ENCRYPTION_KEY = prev;
  });

  const patch = createSlipVerificationSettingsPatch({ authorize: superAdmin });
  await patch(
    new Request("http://localhost/api/admin/system/settings/slip-verification", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        provider: "easyslip",
        apiKey: "easyslip-secret-token-1234",
        timeoutMs: 5000,
      }),
    }),
  );

  const now = new Date();
  const supersededSlip = await SlipSubmissionModel.create({
    groupId: TEST_GROUP_ID,
    paymentId: new mongoose.Types.ObjectId(),
    userId: new mongoose.Types.ObjectId(),
    gridfsFileId: new mongoose.Types.ObjectId(),
    fileHash: "abc",
    mimeType: "image/png",
    fileSize: 100,
    submittedPaidAmountSatang: 10_000,
    supersededAt: now,
    externalVerification: {
      provider: "easyslip",
      status: "pending",
      checkedAt: now,
      amountMatch: "unavailable",
      receiverMatch: "unavailable",
    },
    pendingExternalVerification: {
      enqueuedAt: now,
      nextAttemptAt: now,
      leaseUntil: null,
      attempts: 0,
    },
  });

  let apiCalled = false;
  const run = await processPendingExternalVerifications({
    now: new Date(now.getTime() + 1000),
    deps: {
      fetchImpl: async () => {
        apiCalled = true;
        return Response.json({});
      },
    },
  });
  assert.deepEqual(run, { processed: 0, deferred: 0, skipped: 1 });
  assert.equal(apiCalled, false);

  const updated = await SlipSubmissionModel.findById(supersededSlip._id)
    .select("+pendingExternalVerification")
    .lean();
  assert.equal(updated?.pendingExternalVerification, undefined);
});
