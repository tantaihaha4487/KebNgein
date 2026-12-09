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
import { flushSlipUploadEffects } from "@/lib/billing/slip-upload-outbox";
import {
  EXTERNAL_VERIFY_LEASE_MS,
  EXTERNAL_VERIFY_MAX_ATTEMPTS,
  processPendingExternalVerifications,
} from "@/lib/slip-verification/process-queue";
import { uploadSlipFile } from "@/lib/storage/gridfs";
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

async function setupPendingSlipFixture() {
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

  const studentRecordId = new mongoose.Types.ObjectId();
  const member = await UserModel.create({
    googleId: `member-${studentRecordId}`,
    email: `member-${studentRecordId}@ubu.ac.th`,
    name: "สมชาย ทดสอบ",
    groupId: TEST_GROUP_ID,
    status: "active",
    studentRecordId,
  });
  const collection = await CollectionModel.create({
    groupId: TEST_GROUP_ID,
    type: "urgent",
    title: "Concurrency fixture",
    amountPerMemberSatang: 10_000,
    dueDate: new Date(),
    status: "active",
  });
  const qrPng = await makeSlipQrImage("004", "000A1bC45aBC6789");
  const gridfsFileId = await uploadSlipFile(qrPng, "slip.png", "image/png");
  const now = new Date();
  const paymentId = new mongoose.Types.ObjectId();
  const slip = await SlipSubmissionModel.create({
    groupId: TEST_GROUP_ID,
    paymentId,
    userId: member._id,
    gridfsFileId,
    fileHash: `hash-${paymentId}`,
    mimeType: "image/png",
    fileSize: qrPng.byteLength,
    submittedPaidAmountSatang: 10_000,
    qrTransaction: { bankCode: "004", referenceId: "000A1bC45aBC6789" },
    externalVerification: {
      provider: "easyslip",
      status: "pending",
      checkedAt: now,
      amountMatch: "unavailable",
      receiverMatch: "unavailable",
    },
    externalVerificationEnqueuedAt: now,
    pendingExternalVerification: {
      enqueuedAt: now,
      nextAttemptAt: now,
      leaseUntil: null,
      claimToken: null,
      attempts: 0,
    },
  });
  const payment = await PaymentModel.create({
    _id: paymentId,
    groupId: TEST_GROUP_ID,
    collectionId: collection._id,
    userId: member._id,
    studentRecordId,
    originalAmountSatang: 10_000,
    netAmountDueSatang: 10_000,
    status: "pending_review",
    activeSlipSubmissionId: slip._id,
  });
  const cohortDoc = await CohortGroupModel.findById(TEST_GROUP_ID).lean();
  return { payment, slip, cohortDoc: cohortDoc!, member, collection, now, qrPng };
}

function makeDeferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

test("queue/manual overlap preserves manual reverify result across stale terminal and retry writes", async (t) => {
  const prev = process.env.SLIP_API_ENCRYPTION_KEY;
  process.env.SLIP_API_ENCRYPTION_KEY = ENCRYPTION_KEY;
  t.after(() => {
    if (prev === undefined) delete process.env.SLIP_API_ENCRYPTION_KEY;
    else process.env.SLIP_API_ENCRYPTION_KEY = prev;
  });

  // Case A: manual reverify wins while worker is in-flight, stale worker returns conflicting verified_mismatch
  {
    const { payment, slip, cohortDoc, now } = await setupPendingSlipFixture();
    const entered = makeDeferred();
    const release = makeDeferred();

    const workerPromise = processPendingExternalVerifications({
      now: new Date(now.getTime() + 1000),
      deps: {
        fetchImpl: async () => {
          entered.resolve();
          await release.promise;
          return Response.json({
            success: true,
            data: {
              amountInSlip: 999,
              rawSlip: { transRef: "STALE-MISMATCH", amount: { amount: 999 } },
            },
          });
        },
      },
    });

    await entered.promise;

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
        cohort: cohortDoc,
        cohortCode: cohortDoc.cohortCode,
        groupId: String(TEST_GROUP_ID),
      }),
      fetchImpl: async () =>
        Response.json({
          success: true,
          data: {
            amountInSlip: 100,
            rawSlip: {
              transRef: "MANUAL-MATCH",
              date: "2026-12-03T08:00:00+07:00",
              amount: { amount: 100 },
              receiver: {
                account: { name: { th: "สมชาย ใจดี" }, proxy: { account: "xxx-xxx-5678" } },
              },
            },
          },
        }),
    });

    const manualRes = await reverify(
      new Request(`http://localhost/api/admin/65/payments/${payment._id}/verify-slip`, { method: "POST" }),
      { params: Promise.resolve({ cohort: "65", paymentId: String(payment._id) }) },
    );
    assert.equal(manualRes.status, 200);

    release.resolve();
    const workerSummary = await workerPromise;
    assert.deepEqual(workerSummary, { processed: 0, deferred: 0, skipped: 0 });

    const finalSlip = await SlipSubmissionModel.findById(slip._id)
      .select("+pendingExternalVerification")
      .lean();
    assert.equal(finalSlip?.externalVerification?.status, "verified_match");
    assert.equal(finalSlip?.externalVerification?.transRef, "MANUAL-MATCH");
    assert.equal(finalSlip?.pendingExternalVerification, undefined);
  }

  // Case B: manual reverify wins while worker is in-flight, stale worker hits TimeoutError (retry branch)
  // Must NOT overwrite manual result and must NOT recreate pendingExternalVerification
  await clearCollections("appsettings", "auditlogs", "collections", "payments", "slipsubmissions", "users");
  {
    const { payment, slip, cohortDoc, now } = await setupPendingSlipFixture();
    const entered = makeDeferred();
    const release = makeDeferred();

    const workerPromise = processPendingExternalVerifications({
      now: new Date(now.getTime() + 1000),
      deps: {
        fetchImpl: async () => {
          entered.resolve();
          await release.promise;
          const err = new Error("Timed out");
          err.name = "TimeoutError";
          throw err;
        },
      },
    });

    await entered.promise;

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
        cohort: cohortDoc,
        cohortCode: cohortDoc.cohortCode,
        groupId: String(TEST_GROUP_ID),
      }),
      fetchImpl: async () =>
        Response.json({
          success: true,
          data: {
            amountInSlip: 100,
            rawSlip: {
              transRef: "MANUAL-WINS-RETRY",
              date: "2026-12-03T08:00:00+07:00",
              amount: { amount: 100 },
              receiver: {
                account: { name: { th: "สมชาย ใจดี" }, proxy: { account: "xxx-xxx-5678" } },
              },
            },
          },
        }),
    });

    const manualRes = await reverify(
      new Request(`http://localhost/api/admin/65/payments/${payment._id}/verify-slip`, { method: "POST" }),
      { params: Promise.resolve({ cohort: "65", paymentId: String(payment._id) }) },
    );
    assert.equal(manualRes.status, 200);

    release.resolve();
    const workerSummary = await workerPromise;
    assert.deepEqual(workerSummary, { processed: 0, deferred: 0, skipped: 0 });

    const finalSlip = await SlipSubmissionModel.findById(slip._id)
      .select("+pendingExternalVerification")
      .lean();
    assert.equal(finalSlip?.externalVerification?.status, "verified_match");
    assert.equal(finalSlip?.externalVerification?.transRef, "MANUAL-WINS-RETRY");
    assert.equal(finalSlip?.pendingExternalVerification, undefined);
  }
});

test("stale worker cannot overwrite a reclaimed claim after lease expiry", async (t) => {
  const prev = process.env.SLIP_API_ENCRYPTION_KEY;
  process.env.SLIP_API_ENCRYPTION_KEY = ENCRYPTION_KEY;
  t.after(() => {
    if (prev === undefined) delete process.env.SLIP_API_ENCRYPTION_KEY;
    else process.env.SLIP_API_ENCRYPTION_KEY = prev;
  });

  const { slip, now } = await setupPendingSlipFixture();
  const entered = makeDeferred();
  const release = makeDeferred();
  let clockOffsetMs = 1000;

  // Worker A claims at now + 1000 and stalls inside fetch
  const workerA = processPendingExternalVerifications({
    now: () => new Date(now.getTime() + clockOffsetMs),
    deps: {
      fetchImpl: async () => {
        entered.resolve();
        await release.promise;
        return Response.json({
          success: true,
          data: {
            amountInSlip: 999,
            rawSlip: { transRef: "STALE-WORKER-A", amount: { amount: 999 } },
          },
        });
      },
    },
  });

  await entered.promise;

  // Lease expires -> Worker B reclaims with a fresh claimToken and finishes with verified_match
  clockOffsetMs += EXTERNAL_VERIFY_LEASE_MS + 1000;
  const workerBSummary = await processPendingExternalVerifications({
    now: () => new Date(now.getTime() + clockOffsetMs),
    deps: {
      fetchImpl: async () =>
        Response.json({
          success: true,
          data: {
            amountInSlip: 100,
            rawSlip: {
              transRef: "RECLAIMED-WORKER-B",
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
  assert.deepEqual(workerBSummary, { processed: 1, deferred: 0, skipped: 0 });

  // Now Worker A wakes up and attempts to write stale result -> must be a no-op
  release.resolve();
  const workerASummary = await workerA;
  assert.deepEqual(workerASummary, { processed: 0, deferred: 0, skipped: 0 });

  const finalSlip = await SlipSubmissionModel.findById(slip._id)
    .select("+pendingExternalVerification")
    .lean();
  assert.equal(finalSlip?.externalVerification?.status, "verified_match");
  assert.equal(finalSlip?.externalVerification?.transRef, "RECLAIMED-WORKER-B");
  assert.equal(finalSlip?.pendingExternalVerification, undefined);
});

test("scheduler overlapping an in-progress upload never drops its job, and flushSlipUploadEffects publishes idempotently", async (t) => {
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

  const studentRecordId = new mongoose.Types.ObjectId();
  const member = await UserModel.create({
    googleId: "overlap-member",
    email: "overlap-member@ubu.ac.th",
    name: "สมาชิก ทดสอบ",
    groupId: TEST_GROUP_ID,
    status: "active",
    studentRecordId,
  });
  const collection = await CollectionModel.create({
    groupId: TEST_GROUP_ID,
    type: "urgent",
    title: "Upload overlap fixture",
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
  const gridfsFileId = await uploadSlipFile(qrPng, "slip.png", "image/png");
  const occurredAt = new Date();
  const slipId = new mongoose.Types.ObjectId();

  // Simulate exact moment right after SlipSubmissionModel.create and BEFORE PaymentModel.updateOne attaches activeSlipSubmissionId
  await SlipSubmissionModel.create({
    _id: slipId,
    groupId: TEST_GROUP_ID,
    paymentId: payment._id,
    userId: member._id,
    gridfsFileId,
    fileHash: "overlap-hash",
    mimeType: "image/png",
    fileSize: qrPng.byteLength,
    submittedPaidAmountSatang: 10_000,
    qrTransaction: { bankCode: "004", referenceId: "000A1bC45aBC6789" },
    externalVerification: {
      provider: "easyslip",
      status: "pending",
      checkedAt: occurredAt,
      amountMatch: "unavailable",
      receiverMatch: "unavailable",
    },
  });

  // Scheduler ticks while payment is not yet attached -> must NOT mark skipped or drop anything
  const earlyTick = await processPendingExternalVerifications({
    now: new Date(occurredAt.getTime() + 1000),
  });
  assert.deepEqual(earlyTick, { processed: 0, deferred: 0, skipped: 0 });

  // Now Payment commits activeSlipSubmissionId + pendingSlipUploadEffects
  const pendingEffects = {
    slipId,
    previousSlipId: null,
    reviewWindowId: slipId,
    isReplacement: false,
    actorEmail: member.email,
    memberName: member.name,
    amountSatang: 10_000,
    duplicateWarning: { imageHash: false, referenceId: false },
    enqueueExternalVerification: true,
    occurredAt,
    nextAttemptAt: occurredAt,
  };
  await PaymentModel.updateOne(
    { _id: payment._id },
    {
      $set: {
        activeSlipSubmissionId: slipId,
        pendingSlipUploadEffects: pendingEffects,
        status: "pending_review",
      },
    },
  );

  // Flush effects publishes the job now that the slip is attached
  const flushed = await flushSlipUploadEffects(payment, pendingEffects);
  assert.equal(flushed, true);

  const workerRun = await processPendingExternalVerifications({
    now: new Date(occurredAt.getTime() + 2000),
    deps: {
      fetchImpl: async () =>
        Response.json({
          success: true,
          data: {
            amountInSlip: 100,
            rawSlip: {
              transRef: "OVERLAP-OK",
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
  assert.deepEqual(workerRun, { processed: 1, deferred: 0, skipped: 0 });

  // Even if flushSlipUploadEffects replays again later, externalVerificationEnqueuedAt prevents re-enqueueing
  await flushSlipUploadEffects(payment, pendingEffects);

  const finalSlip = await SlipSubmissionModel.findById(slipId)
    .select("+pendingExternalVerification")
    .lean();
  assert.equal(finalSlip?.externalVerification?.status, "verified_match");
  assert.equal(finalSlip?.externalVerification?.transRef, "OVERLAP-OK");
  assert.equal(finalSlip?.pendingExternalVerification, undefined);

  const finalPayment = await PaymentModel.findById(payment._id).lean();
  assert.equal(finalPayment?.status, "pending_review");
});

test("disabling provider clears pending status on queued slip", async () => {
  const { slip } = await setupPendingSlipFixture();

  const patch = createSlipVerificationSettingsPatch({ authorize: superAdmin });
  const res = await patch(
    new Request("http://localhost/api/admin/system/settings/slip-verification", {
      method: "PATCH",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({ provider: "none" }),
    }),
  );
  assert.equal(res.status, 200);

  const summary = await processPendingExternalVerifications();
  assert.deepEqual(summary, { processed: 0, deferred: 0, skipped: 1 });

  const updatedSlip = await SlipSubmissionModel.findById(slip._id)
    .select("+pendingExternalVerification")
    .lean();
  assert.equal(updatedSlip?.pendingExternalVerification, undefined);
  assert.equal(updatedSlip?.externalVerification, undefined);
});

test("disabling provider preserves prior non-pending result when discarding queued slip", async () => {
  const { slip, now } = await setupPendingSlipFixture();

  await SlipSubmissionModel.updateOne(
    { _id: slip._id },
    {
      $set: {
        externalVerification: {
          provider: "easyslip",
          status: "timeout",
          checkedAt: now,
          verifiedAmountSatang: null,
          receiverName: null,
          receiverAccount: null,
          senderName: null,
          sendingBank: null,
          receivingBank: null,
          transRef: null,
          transDateTime: null,
          amountMatch: "unavailable",
          receiverMatch: "unavailable",
          errorCode: "timeout",
          errorMessage: "Provider request timed out",
        },
      },
    },
  );

  const patch = createSlipVerificationSettingsPatch({ authorize: superAdmin });
  const res = await patch(
    new Request("http://localhost/api/admin/system/settings/slip-verification", {
      method: "PATCH",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({ provider: "none" }),
    }),
  );
  assert.equal(res.status, 200);

  const summary = await processPendingExternalVerifications();
  assert.deepEqual(summary, { processed: 0, deferred: 0, skipped: 1 });

  const updatedSlip = await SlipSubmissionModel.findById(slip._id)
    .select("+pendingExternalVerification")
    .lean();
  assert.equal(updatedSlip?.pendingExternalVerification, undefined);
  assert.equal(updatedSlip?.externalVerification?.status, "timeout");
});

test("discarding queued slip for non-reviewable payment clears pending status", async () => {
  const { payment, slip } = await setupPendingSlipFixture();

  await PaymentModel.updateOne(
    { _id: payment._id },
    { $set: { status: "paid" } },
  );

  const summary = await processPendingExternalVerifications();
  assert.deepEqual(summary, { processed: 0, deferred: 0, skipped: 1 });

  const updatedSlip = await SlipSubmissionModel.findById(slip._id)
    .select("+pendingExternalVerification")
    .lean();
  assert.equal(updatedSlip?.pendingExternalVerification, undefined);
  assert.equal(updatedSlip?.externalVerification, undefined);
});

test("transient write failure on last attempt keeps pending job recoverable instead of discarding it", async () => {
  const { slip, now } = await setupPendingSlipFixture();

  await SlipSubmissionModel.updateOne(
    { _id: slip._id },
    { $set: { "pendingExternalVerification.attempts": EXTERNAL_VERIFY_MAX_ATTEMPTS - 1 } },
  );

  const origFindOne = PaymentModel.findOne.bind(PaymentModel);
  const origUpdateOne = SlipSubmissionModel.updateOne.bind(SlipSubmissionModel);
  let fallbackCalls = 0;

  try {
    let throwCount = 0;
    PaymentModel.findOne = ((...args: Parameters<typeof origFindOne>) => {
      if (throwCount === 0) {
        throwCount++;
        throw new Error("transient read failure");
      }
      return origFindOne(...args);
    }) as typeof PaymentModel.findOne;

    let rejectedTerminalWrite = false;
    SlipSubmissionModel.updateOne = ((
      filter: Parameters<typeof origUpdateOne>[0],
      update: Parameters<typeof origUpdateOne>[1],
      options?: Parameters<typeof origUpdateOne>[2],
    ) => {
      const f = filter as Record<string, unknown>;
      if (f["externalVerification.status"] === "pending" && !rejectedTerminalWrite) {
        rejectedTerminalWrite = true;
        return Promise.reject(new Error("transient write failure"));
      }
      if (
        update &&
        typeof update === "object" &&
        "$unset" in update &&
        (update as { $unset?: Record<string, unknown> }).$unset?.pendingExternalVerification
      ) {
        fallbackCalls++;
      }
      return origUpdateOne(filter, update, options);
    }) as typeof SlipSubmissionModel.updateOne;

    const firstRun = await processPendingExternalVerifications({ now });
    assert.deepEqual(firstRun, { processed: 0, deferred: 0, skipped: 0 });
    assert.equal(rejectedTerminalWrite, true);
    assert.equal(fallbackCalls, 0);
  } finally {
    PaymentModel.findOne = origFindOne;
    SlipSubmissionModel.updateOne = origUpdateOne;
  }

  const stillPending = await SlipSubmissionModel.findById(slip._id)
    .select("+pendingExternalVerification")
    .lean();
  assert.equal(stillPending?.externalVerification?.status, "pending");
  assert.equal(stillPending?.pendingExternalVerification?.attempts, EXTERNAL_VERIFY_MAX_ATTEMPTS);

  const afterLease = new Date(now.getTime() + EXTERNAL_VERIFY_LEASE_MS + 1_000);
  try {
    let throwOnRecovery = false;
    PaymentModel.findOne = ((...args: Parameters<typeof origFindOne>) => {
      if (!throwOnRecovery) {
        throwOnRecovery = true;
        throw new Error("terminal read failure after recovery");
      }
      return origFindOne(...args);
    }) as typeof PaymentModel.findOne;

    const recoveryRun = await processPendingExternalVerifications({ now: afterLease });
    assert.deepEqual(recoveryRun, { processed: 1, deferred: 0, skipped: 0 });
  } finally {
    PaymentModel.findOne = origFindOne;
  }

  const recoveredSlip = await SlipSubmissionModel.findById(slip._id)
    .select("+pendingExternalVerification")
    .lean();
  assert.equal(recoveredSlip?.pendingExternalVerification, undefined);
  assert.equal(recoveredSlip?.externalVerification?.status, "api_error");
  assert.equal(recoveredSlip?.externalVerification?.errorCode, "unexpected_error");
});

test("last-attempt error preserves prior non-pending result via guarded fallback cleanup", async () => {
  const { slip, now } = await setupPendingSlipFixture();

  await SlipSubmissionModel.updateOne(
    { _id: slip._id },
    {
      $set: {
        "pendingExternalVerification.attempts": EXTERNAL_VERIFY_MAX_ATTEMPTS - 1,
        externalVerification: {
          provider: "easyslip",
          status: "timeout",
          checkedAt: now,
          verifiedAmountSatang: null,
          receiverName: null,
          receiverAccount: null,
          senderName: null,
          sendingBank: null,
          receivingBank: null,
          transRef: null,
          transDateTime: null,
          amountMatch: "unavailable",
          receiverMatch: "unavailable",
          errorCode: "timeout",
          errorMessage: "Provider request timed out",
        },
      },
    },
  );

  const origFindOne = PaymentModel.findOne.bind(PaymentModel);
  try {
    let thrown = false;
    PaymentModel.findOne = ((...args: Parameters<typeof origFindOne>) => {
      if (!thrown) {
        thrown = true;
        throw new Error("transient read failure");
      }
      return origFindOne(...args);
    }) as typeof PaymentModel.findOne;

    const run = await processPendingExternalVerifications({ now });
    assert.deepEqual(run, { processed: 1, deferred: 0, skipped: 0 });
  } finally {
    PaymentModel.findOne = origFindOne;
  }

  const updatedSlip = await SlipSubmissionModel.findById(slip._id)
    .select("+pendingExternalVerification")
    .lean();
  assert.equal(updatedSlip?.pendingExternalVerification, undefined);
  assert.equal(updatedSlip?.externalVerification?.status, "timeout");
});

test("queued and manual EasySlip verification compare the receiving account saved on the bill", async (t) => {
  const previousKey = process.env.SLIP_API_ENCRYPTION_KEY;
  process.env.SLIP_API_ENCRYPTION_KEY = ENCRYPTION_KEY;
  t.after(() => {
    if (previousKey === undefined) delete process.env.SLIP_API_ENCRYPTION_KEY;
    else process.env.SLIP_API_ENCRYPTION_KEY = previousKey;
  });

  const { collection, payment, slip, cohortDoc, now } = await setupPendingSlipFixture();
  await CollectionModel.updateOne({ _id: collection._id, groupId: TEST_GROUP_ID }, {
    $set: {
      paymentDestination: {
        source: "system_default",
        promptPayEnabled: false,
        bankTransferEnabled: true,
        bankName: "ธนาคารกสิกรไทย",
        bankAccountNumber: "1234567890",
        bankAccountName: "บัญชีกลาง ทดสอบ",
      },
    },
  });

  const fetchImpl = async () => Response.json({
    success: true,
    data: {
      amountInSlip: 100,
      rawSlip: {
        transRef: "FIXED-DESTINATION",
        amount: { amount: 100 },
        receiver: {
          account: { name: { th: "บัญชีกลาง ทดสอบ" }, bank: { account: "xxx-xxx-7890" } },
        },
      },
    },
  });

  assert.deepEqual(
    await processPendingExternalVerifications({ now, deps: { fetchImpl } }),
    { processed: 1, deferred: 0, skipped: 0 },
  );
  const stored = await SlipSubmissionModel.findById(slip._id).lean();
  assert.equal(stored?.externalVerification?.receiverMatch, "match");

  const reverify = createAdminVerifySlipPost({
    authorize: async () => ({
      user: await superAdmin(),
      cohort: cohortDoc,
      cohortCode: cohortDoc.cohortCode,
      groupId: String(TEST_GROUP_ID),
    }),
    fetchImpl,
  });
  const response = await reverify(
    new Request("http://localhost/api/admin/65/payments/test/verify-slip", { method: "POST" }),
    { params: Promise.resolve({ cohort: cohortDoc.cohortCode, paymentId: String(payment._id) }) },
  );
  assert.equal(response.status, 200);
  assert.equal((await SlipSubmissionModel.findById(slip._id).lean())?.externalVerification?.status, "verified_match");
  assert.equal((await PaymentModel.findById(payment._id).lean())?.status, "pending_review");
});
