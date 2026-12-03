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

test("PATCH fails closed without SLIP_API_ENCRYPTION_KEY, encrypts secrets when set, blocks SSRF, and never leaks secrets", async (t) => {
  const prev = process.env.SLIP_API_ENCRYPTION_KEY;
  delete process.env.SLIP_API_ENCRYPTION_KEY;
  t.after(() => {
    if (prev === undefined) delete process.env.SLIP_API_ENCRYPTION_KEY;
    else process.env.SLIP_API_ENCRYPTION_KEY = prev;
  });

  const get = createSlipVerificationSettingsGet({ authorize: superAdmin });
  const patch = createSlipVerificationSettingsPatch({
    authorize: superAdmin,
    lookup: async () => [{ address: "93.184.216.34" }],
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

  // SSRF URL must be rejected
  const ssrfRes = await patch(
    new Request("http://localhost/api/admin/system/settings/slip-verification", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        provider: "custom",
        customEndpointUrl: "http://169.254.169.254/latest/meta-data",
        timeoutMs: 5000,
      }),
    }),
  );
  assert.equal(ssrfRes.status, 400);

  // Valid save encrypts key and masks response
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
    settings: { provider: string; hasApiKey: boolean; apiKeyMask: string; encryptedApiKey?: string };
  };
  assert.equal(saveBody.settings.provider, "easyslip");
  assert.equal(saveBody.settings.hasApiKey, true);
  assert.equal(saveBody.settings.apiKeyMask, "••••7788");
  assert.equal(saveBody.settings.encryptedApiKey, undefined);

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

test("member slip upload fails open on external API timeout and admin can re-verify later", async (t) => {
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

  const memberPost = createMemberSlipPost(
    async () => ({
      id: String(member._id),
      email: member.email,
      name: member.name,
      groupId: String(TEST_GROUP_ID),
      role: "member",
      isGroupAdmin: false,
      isSuperAdmin: false,
      status: "active",
      studentRecordId: String(studentRecordId),
    }),
    {
      fetchImpl: async () => {
        const err = new Error("Timed out");
        err.name = "TimeoutError";
        throw err;
      },
    },
  );

  const uploadRes = await memberPost(
    new Request(`http://localhost/api/member/payments/${payment._id}/slip`, {
      method: "POST",
      body: form,
    }),
    { params: Promise.resolve({ paymentId: String(payment._id) }) },
  );

  // Must fail open and still put payment into pending_review
  assert.equal(uploadRes.status, 200);
  const updatedPayment = await PaymentModel.findById(payment._id).lean();
  assert.equal(updatedPayment?.status, "pending_review");

  const initialSlip = await SlipSubmissionModel.findById(updatedPayment?.activeSlipSubmissionId).lean();
  assert.equal(initialSlip?.externalVerification?.status, "timeout");

  // Admin re-verifies after API recovers; Payment.status must still stay pending_review (advisory-only)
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
        status: 200,
        data: {
          transRef: "000A1bC45aBC6789",
          date: "2026-12-03T08:00:00+07:00",
          amount: { amount: 100 },
          receiver: {
            account: { name: { th: "สมชาย ใจดี" }, proxy: { account: "xxx-xxx-5678" } },
          },
        },
      }),
  });

  const reverifyRes = await reverify(
    new Request(`http://localhost/api/admin/65/payments/${payment._id}/verify-slip`, { method: "POST" }),
    { params: Promise.resolve({ cohort: "65", paymentId: String(payment._id) }) },
  );
  assert.equal(reverifyRes.status, 200);

  const reverifiedSlip = await SlipSubmissionModel.findById(initialSlip?._id).lean();
  assert.equal(reverifiedSlip?.externalVerification?.status, "verified_match");
  assert.equal(reverifiedSlip?.externalVerification?.verifiedAmountSatang, 10_000);

  const paymentAfterReverify = await PaymentModel.findById(payment._id).lean();
  assert.equal(paymentAfterReverify?.status, "pending_review");
});
