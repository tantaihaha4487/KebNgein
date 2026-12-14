import { after, before, beforeEach, describe, test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import {
  AppSettingsModel,
  BillingCycleModel,
  CohortGroupModel,
  CollectionModel,
  NotificationJobModel,
  NotificationLogModel,
  PaymentModel,
  SlipSubmissionModel,
  UserModel,
} from "@/lib/db/models";
import type { SendEmailInput } from "@/lib/email/resend-client";
import { generatePromptPayQrBuffer } from "@/lib/qr/promptpay";
import { enqueueStudentReview } from "@/lib/notifications/enqueue";
import { processNotificationQueue } from "@/lib/notifications/process-queue";
import { createDeadline } from "@/lib/runtime/deadline";
import {
  clearCollections,
  connectTestDb,
  disconnectTestDb,
  TEST_GROUP_ID,
} from "../setup/test-db";

describe("processNotificationQueue leases and live payment data", () => {
  before(async () => {
    await connectTestDb();
    await NotificationJobModel.syncIndexes();
  });
  after(disconnectTestDb);
  beforeEach(async () => {
    await clearCollections(
      "appsettings",
      "billingcycles",
      "notificationjobs",
      "notificationlogs",
      "collections",
      "payments",
      "users"
    );
    await AppSettingsModel.create({
      _id: "app-settings",
      emailSendingEnabled: true,
    });
  });

  const now = new Date("2026-07-26T02:00:00.000Z");
  const send = async () => ({ providerMessageId: "test-message" });

  async function makeSimpleJob(
    overrides: Record<string, unknown> = {}
  ) {
    return NotificationJobModel.create({
      groupId: TEST_GROUP_ID,
      type: "credit_available",
      recipientEmail: "member@ubu.ac.th",
      templateData: {
        memberName: "สมาชิก",
        balanceSatang: 10000,
        openPayments: [],
        paymentUrl: "https://example.test/dashboard",
      },
      scheduledFor: new Date(now.getTime() - 60_000),
      ...overrides,
    });
  }

  async function reviewUser(status: "active" | "rejected" = "rejected") {
    return UserModel.create({
      googleId: "test-review",
      email: "review@example.test",
      name: "Test",
      status,
      studentReviewId: new mongoose.Types.ObjectId(),
      rejectionReason: status === "rejected" ? "<script> & ตรวจสอบรหัส" : null,
    });
  }

  async function enableReviews(emailSendingEnabled = true) {
    await AppSettingsModel.updateOne({}, { studentReviewEmailsEnabled: true, emailSendingEnabled });
  }

  function useReviewOrigin(t: TestContext) {
    const original = process.env.APP_URL;
    process.env.APP_URL = "https://review.example.test";
    t.after(() => {
      if (original === undefined) delete process.env.APP_URL;
      else process.env.APP_URL = original;
    });
  }

  test("default off, duplicate enqueue and master pause preserve one approval", async (t) => {
    useReviewOrigin(t);
    const user = await reviewUser("active");
    await enqueueStudentReview(user);
    assert.equal(await NotificationJobModel.countDocuments(), 0);
    await enableReviews(false);
    await Promise.all([enqueueStudentReview(user), enqueueStudentReview(user)]);
    assert.equal(await NotificationJobModel.countDocuments(), 1);
    assert.equal((await processNotificationQueue({ send })).claimed, 0);
    await enableReviews();
    const sent: SendEmailInput[] = [];
    await processNotificationQueue({ send: async input => { sent.push(input); return send(); } });
    assert.equal(sent.length, 1);
    assert.match(sent[0].subject, /ผ่านการตรวจแล้ว/);
    assert.ok(sent[0].html.includes('href="https://review.example.test/"'));
    assert.match(sent[0].text, /เข้าใช้งาน/);
  });

  test("groupless rejection goes to the current account and the next cohort job runs", async (t) => {
    useReviewOrigin(t);
    await enableReviews();
    const user = await reviewUser();
    await enqueueStudentReview(user);
    await UserModel.updateOne({ _id: user._id }, { email: "current@example.test" });
    await makeSimpleJob({ scheduledFor: new Date(Date.now() + 1000) });
    const sent: SendEmailInput[] = [];
    const result = await processNotificationQueue({
      now: () => new Date(Date.now() + 2000),
      send: async input => { sent.push(input); return send(); },
    });
    assert.equal(result.sent, 2);
    assert.equal(sent[0].to, "current@example.test");
    assert.match(sent[0].subject, /ยังไม่ผ่าน/);
    assert.ok(sent[0].text.includes(user.rejectionReason!));
    assert.match(sent[0].html, /&lt;script&gt; &amp; ตรวจสอบรหัส/);
    assert.doesNotMatch(sent[0].html, /<script>/);
    assert.ok(sent[0].html.includes('href="https://review.example.test/onboarding/rejected"'));
    await assert.rejects(makeSimpleJob({ groupId: null }), /groupId/);
  });

  test("master switched off during processing pauses the next review without consuming an attempt", async () => {
    await enableReviews();
    await makeSimpleJob();
    const user = await reviewUser();
    await enqueueStudentReview(user);
    const result = await processNotificationQueue({ send: async () => {
      await enableReviews(false);
      return send();
    } });
    assert.equal(result.sent, 1);
    const job = await NotificationJobModel.findById(user.studentReviewId);
    assert.equal(job?.status, "queued");
    assert.equal(job?.attempts, 0);
    assert.equal(job?.leaseExpiresAt, null);
  });

  test("review retries keep one provider key and a failed sent log does not cause a third send", async (t) => {
    await enableReviews();
    const user = await reviewUser();
    await enqueueStudentReview(user);
    await makeSimpleJob({ scheduledFor: new Date(Date.now() + 1000) });
    const keys: (string | undefined)[] = [];
    const result = await processNotificationQueue({
      now: () => new Date(Date.now() + 2000),
      send: async input => {
        keys.push(input.idempotencyKey);
        if (keys.length === 1) throw new Error("provider timeout");
        if (keys.length === 2) {
          t.mock.method(NotificationLogModel, "create", async () => {
            throw new Error("log unavailable");
          }, { times: 1 });
        }
        return send();
      },
    });
    const key = `student-review/${user.studentReviewId}`;
    assert.deepEqual(keys, [key, key, undefined]);
    assert.equal(result.sent, 2);
    assert.equal((await NotificationJobModel.findById(user.studentReviewId))?.status, "sent");
  });

  for (const change of ["disabled", "deleted"]) {
    test(`cancel approval for a ${change} account`, async () => {
      await enableReviews();
      const user = await reviewUser("active");
      await enqueueStudentReview(user);
      if (change === "deleted") await UserModel.deleteOne({ _id: user._id });
      else await UserModel.updateOne({ _id: user._id }, { status: "disabled" });
      assert.equal((await processNotificationQueue({ send })).cancelled, 1);
    });
  }

  for (const change of ["resubmit", "same result again", "status changed", "feature off"]) {
    test(`cancel stale review: ${change}`, async () => {
      await enableReviews();
      const user = await reviewUser();
      await enqueueStudentReview(user);
      if (change === "feature off") await AppSettingsModel.updateOne({}, { studentReviewEmailsEnabled: false });
      else await UserModel.updateOne({ _id: user._id }, change === "resubmit"
        ? { status: "pending", studentReviewId: null }
        : change === "status changed" ? { status: "active" } : { studentReviewId: new mongoose.Types.ObjectId() });
      assert.equal((await processNotificationQueue({ send })).cancelled, 1);
      assert.equal((await NotificationJobModel.findById(user.studentReviewId))?.status, "cancelled");
    });
  }

  test("queue insert failure does not throw or undo a decision", async (t) => {
    await enableReviews();
    const user = await reviewUser();
    t.mock.method(NotificationJobModel, "create", async () => { throw new Error("test failure"); });
    await enqueueStudentReview(user);
    assert.equal((await UserModel.findById(user._id))?.status, "rejected");
  });

  test("initial and resent notices use the confirmed account and QR after settings change", async (t) => {
    const confirmedId = "0812345678";
    const currentCohortId = "0899999876";
    const currentCentralId = "0822222222";
    const cohort = await CohortGroupModel.findById(TEST_GROUP_ID).lean();
    assert.ok(cohort);
    t.after(async () => {
      await CohortGroupModel.updateOne({ _id: TEST_GROUP_ID }, { $set: { settings: cohort.settings } });
    });
    await CohortGroupModel.updateOne({ _id: TEST_GROUP_ID }, {
      $set: {
        "settings.promptPayEnabled": true,
        "settings.promptPayId": currentCohortId,
        "settings.emailTemplateBody": `{paymentChannels}\n${currentCohortId} / ${currentCentralId}`,
      },
    });
    await AppSettingsModel.updateOne({}, { $set: { "paymentChannels.promptPayId": currentCentralId } });
    const collection = await CollectionModel.create({
      groupId: TEST_GROUP_ID,
      type: "urgent",
      title: "Original destination",
      amountPerMemberSatang: 10000,
      dueDate: now,
      status: "active",
      paymentDestination: {
        source: "system_default", promptPayEnabled: true, promptPayId: confirmedId,
        promptPayRecipientName: "บัญชีกลางเดิม", bankTransferEnabled: false,
      },
    });
    for (const type of ["collection_notice", "manual_resend"]) {
      await makeSimpleJob({
        type, collectionId: collection._id,
        templateData: {
          memberName: "Test member", collectionTitle: "Original destination", reason: "",
          dueDate: now.toISOString(), originalAmountSatang: 10000,
          balanceAppliedSatang: 0, netAmountDueSatang: 10000, studentId: "",
          paymentUrl: "https://example.test/payments/test",
        },
      });
    }
    const rendered: SendEmailInput[] = [];
    const result = await processNotificationQueue({
      now: () => now,
      send: async (message) => { rendered.push(message); return { providerMessageId: "fake" }; },
    });
    assert.equal(result.sent, 2);
    const expectedQr = await generatePromptPayQrBuffer(confirmedId, 10000);
    for (const message of rendered) {
      assert.match(message.text, /0812345678/);
      assert.match(message.text, /บัญชีกลางเดิม/);
      assert.doesNotMatch(message.text, /0899999876|0822222222/);
      assert.deepEqual(message.attachments?.find(({ filename }) => filename === "promptpay-qr.png")?.content, expectedQr);
    }
  });

  test("reclaims an expired lease and clears it after sending", async () => {
    const job = await makeSimpleJob({
      status: "processing",
      attempts: 1,
      leaseExpiresAt: new Date(now.getTime() - 1),
    });

    const result = await processNotificationQueue({
      send,
      now: () => now,
    });
    assert.equal(result.claimed, 1);
    assert.equal(result.sent, 1);
    const fresh = await NotificationJobModel.findById(job._id).lean();
    assert.equal(fresh!.status, "sent");
    assert.equal(fresh!.leaseExpiresAt, null);
  });

  test("does not reclaim a live lease", async () => {
    await makeSimpleJob({
      status: "processing",
      attempts: 1,
      leaseExpiresAt: new Date(now.getTime() + 5 * 60_000),
    });

    const result = await processNotificationQueue({
      send,
      now: () => now,
    });
    assert.equal(result.claimed, 0);
    assert.equal(result.sent, 0);
  });

  test("fails an exhausted reclaimed job without invoking the sender", async () => {
    const job = await makeSimpleJob({
      status: "processing",
      attempts: 3,
      maxAttempts: 3,
      leaseExpiresAt: new Date(now.getTime() - 1),
    });
    let sends = 0;

    const result = await processNotificationQueue({
      send: async () => {
        sends++;
        return { providerMessageId: "must-not-send" };
      },
      now: () => now,
    });
    assert.equal(sends, 0);
    assert.equal(result.failed, 1);
    const fresh = await NotificationJobModel.findById(job._id).lean();
    assert.equal(fresh!.status, "failed");
    assert.equal(fresh!.leaseExpiresAt, null);
    assert.equal(
      await NotificationLogModel.countDocuments({
        notificationJobId: job._id,
        status: "failed",
      }),
      1
    );
  });

  test("two concurrent processors claim and send one queued job once", async () => {
    await makeSimpleJob();
    let sends = 0;
    const countingSend = async () => {
      sends++;
      return { providerMessageId: `message-${sends}` };
    };

    const [first, second] = await Promise.all([
      processNotificationQueue({ send: countingSend, now: () => now }),
      processNotificationQueue({ send: countingSend, now: () => now }),
    ]);
    assert.equal(first.claimed + second.claimed, 1);
    assert.equal(sends, 1);
  });

  test("a zero budget claims nothing", async () => {
    await makeSimpleJob();
    const result = await processNotificationQueue({
      send,
      deadline: createDeadline(0),
      now: () => now,
    });
    assert.equal(result.claimed, 0);
    assert.equal(result.budgetExhausted, true);
  });

  async function makeCollectionNotice(status: "unpaid" | "paid_by_credit") {
    const collection = await CollectionModel.create({
      groupId: TEST_GROUP_ID,
      type: "urgent",
      title: "ค่ากิจกรรม",
      amountPerMemberSatang: 10000,
      dueDate: new Date("2026-07-30T00:00:00.000Z"),
      status: "active",
      memberSnapshot: [],
    });
    const userId = new mongoose.Types.ObjectId();
    await UserModel.create({
      groupId: TEST_GROUP_ID,
      _id: userId,
      googleId: String(new mongoose.Types.ObjectId()),
      email: "member@ubu.ac.th",
      name: "สมาชิก",
      status: "active",
      studentRecordId: new mongoose.Types.ObjectId(),
      balanceSatang: 0,
      pdpaConsentAt: new Date(),
    });
    const payment = await PaymentModel.create({
      groupId: TEST_GROUP_ID,
      collectionId: collection._id,
      userId,
      studentRecordId: new mongoose.Types.ObjectId(),
      originalAmountSatang: 10000,
      balanceAppliedSatang: 0,
      netAmountDueSatang: 10000,
      status,
    });
    const job = await NotificationJobModel.create({
      groupId: TEST_GROUP_ID,
      type: "collection_notice",
      recipientEmail: "member@ubu.ac.th",
      recipientUserId: userId,
      collectionId: collection._id,
      paymentId: payment._id,
      scheduledFor: new Date(now.getTime() - 60_000),
      templateData: {
        memberName: "สมาชิก",
        collectionTitle: collection.title,
        reason: "",
        dueDate: collection.dueDate.toISOString(),
        originalAmountSatang: 10000,
        balanceAppliedSatang: 0,
        netAmountDueSatang: 10000,
        studentId: "66000000000",
        paymentUrl: "https://example.test/payments/1",
      },
    });
    return { job, payment };
  }

  test("cancels a stale collection notice after its payment settles", async () => {
    const { job } = await makeCollectionNotice("paid_by_credit");
    let sends = 0;

    const result = await processNotificationQueue({
      send: async () => {
        sends++;
        return { providerMessageId: "must-not-send" };
      },
      now: () => now,
    });
    assert.equal(sends, 0);
    assert.equal(result.cancelled, 1);
    const fresh = await NotificationJobModel.findById(job._id).lean();
    assert.equal(fresh!.status, "cancelled");
    assert.equal(fresh!.leaseExpiresAt, null);
  });

  test("renders a reduced live payment amount instead of the queued amount", async () => {
    const { payment } = await makeCollectionNotice("unpaid");
    await PaymentModel.findByIdAndUpdate(payment._id, {
      $set: { netAmountDueSatang: 5000 },
    });
    let subject = "";

    const result = await processNotificationQueue({
      send: async (input) => {
        subject = input.subject;
        return { providerMessageId: "live-amount" };
      },
      now: () => now,
    });
    assert.equal(result.sent, 1);
    assert.match(subject, /50\.00/);
  });

  test("sends a queued notice to the user's current email", async () => {
    const { job, payment } = await makeCollectionNotice("unpaid");
    const currentEmail = "updated-member@ubu.ac.th";
    await UserModel.updateOne({ _id: payment.userId }, { $set: { email: currentEmail } });
    let recipient = "";

    const result = await processNotificationQueue({
      send: async (input) => {
        recipient = input.to;
        return { providerMessageId: "current-recipient" };
      },
      now: () => now,
    });

    assert.equal(result.sent, 1);
    assert.equal(recipient, currentEmail);
    assert.equal((await NotificationJobModel.findById(job._id).lean())?.recipientEmail, currentEmail);
  });

  async function makeAdminSlipNotice({ supersededReview = false } = {}) {
    const { job, payment } = await makeCollectionNotice("unpaid");
    const initialSlipSubmissionId = new mongoose.Types.ObjectId();
    const currentSlip = await SlipSubmissionModel.create({
      groupId: payment.groupId,
      paymentId: payment._id,
      userId: payment.userId,
      gridfsFileId: new mongoose.Types.ObjectId(),
      fileHash: "synthetic-slip-for-notification",
      mimeType: "image/png",
      fileSize: 16,
      submittedPaidAmountSatang: 4250,
    });
    await PaymentModel.updateOne({ _id: payment._id }, {
      $set: {
        status: "pending_review",
        activeSlipSubmissionId: currentSlip._id,
        pendingSlipReview: { initialSlipSubmissionId, uploadCount: 2 },
      },
    });
    await CohortGroupModel.updateOne({ _id: TEST_GROUP_ID }, {
      $set: { "settings.adminSlipEmailsEnabled": true },
    });
    job.type = "admin_slip_submitted";
    job.templateData = {
      memberName: "สมาชิก",
      collectionTitle: "ค่ากิจกรรม",
      submittedPaidAmountSatang: 10000,
      reviewUrl: "https://example.test/admin/65/payments/1",
      reviewWindowId: String(supersededReview ? new mongoose.Types.ObjectId() : initialSlipSubmissionId),
    };
    await job.save();
    return { job, recipientId: payment.userId };
  }

  test("sends to a current cohort admin using the latest active slip amount", async () => {
    const { recipientId } = await makeAdminSlipNotice();
    const currentEmail = "cohort-admin@ubu.ac.th";
    await UserModel.updateOne({ _id: recipientId }, {
      $set: { isGroupAdmin: true, email: currentEmail },
    });
    const sent: SendEmailInput[] = [];
    const result = await processNotificationQueue({
      send: async (input) => {
        sent.push(input);
        return { providerMessageId: "latest-slip-notice" };
      },
      now: () => now,
    });
    assert.equal(result.sent, 1);
    assert.equal(sent[0]?.to, currentEmail);
    assert.match(sent[0]?.text ?? "", /42\.50/);
    assert.doesNotMatch(sent[0]?.text ?? "", /100\.00/);
  });

  test("allows an active Super admin to receive a legacy slip notice", async () => {
    const { job, recipientId } = await makeAdminSlipNotice();
    await UserModel.updateOne({ _id: recipientId }, {
      $set: { isSuperAdmin: true, superAdminSource: "ui", groupId: null },
    });
    await NotificationJobModel.updateOne({ _id: job._id }, { $unset: { "templateData.reviewWindowId": 1 } });
    const result = await processNotificationQueue({ send, now: () => now });
    assert.equal(result.sent, 1);
  });

  test("honors the current environment grant without waiting for a login", async (t) => {
    const { recipientId } = await makeAdminSlipNotice();
    const email = "env-admin@ubu.ac.th";
    const previous = process.env.ADMIN_EMAILS;
    t.after(() => {
      if (previous === undefined) delete process.env.ADMIN_EMAILS;
      else process.env.ADMIN_EMAILS = previous;
    });
    process.env.ADMIN_EMAILS = email;
    await UserModel.updateOne({ _id: recipientId }, {
      $set: { isSuperAdmin: true, superAdminSource: "env", groupId: null, email },
    });
    const result = await processNotificationQueue({ send, now: () => now });
    assert.equal(result.sent, 1);
  });

  for (const scenario of ["demoted", "moved", "disabled", "unbound", "env-removed", "superseded", "cancelled-collection"] as const) {
    test(`cancels a queued admin slip notice when ${scenario}`, async (t) => {
      const { job, recipientId } = await makeAdminSlipNotice({ supersededReview: scenario === "superseded" });
      await UserModel.updateOne({ _id: recipientId }, {
        $set: {
          isGroupAdmin: scenario !== "demoted",
          groupId: scenario === "moved" ? new mongoose.Types.ObjectId() : TEST_GROUP_ID,
          status: scenario === "disabled" ? "disabled" : "active",
        },
      });
      if (scenario === "unbound") {
        await NotificationJobModel.updateOne({ _id: job._id }, { $set: { recipientUserId: null } });
      }
      if (scenario === "env-removed") {
        const previous = process.env.ADMIN_EMAILS;
        t.after(() => {
          if (previous === undefined) delete process.env.ADMIN_EMAILS;
          else process.env.ADMIN_EMAILS = previous;
        });
        process.env.ADMIN_EMAILS = "";
        await UserModel.updateOne({ _id: recipientId }, {
          $set: { isGroupAdmin: false, isSuperAdmin: true, superAdminSource: "env" },
        });
      }
      if (scenario === "cancelled-collection") {
        await CollectionModel.updateOne({ _id: job.collectionId }, { $set: { status: "cancelled" } });
      }

      let sends = 0;
      const result = await processNotificationQueue({
        send: async () => {
          sends++;
          return { providerMessageId: "unexpected-send" };
        },
        now: () => now,
      });
      assert.equal(sends, 0);
      assert.equal(result.cancelled, 1);
      const fresh = await NotificationJobModel.findById(job._id).lean();
      assert.equal(fresh?.status, "cancelled");
      assert.equal(fresh?.leaseExpiresAt, null);
    });
  }

  test("uses a live cycle name and current enabled destinations for a legacy queued notice", async () => {
    const { job, payment } = await makeCollectionNotice("unpaid");
    const cycle = await BillingCycleModel.create({
      groupId: TEST_GROUP_ID,
      name: "รอบประจำเดือน",
      collectionTitleTemplate: "ค่ากิจกรรม",
      amountSatang: 10000,
      intervalDays: 30,
      startDate: now,
      nextRunAt: now,
      createdBy: payment.userId,
    });
    await CollectionModel.updateOne(
      { _id: payment.collectionId, groupId: TEST_GROUP_ID },
      { $set: { type: "recurring", billingCycleId: cycle._id } },
    );
    await NotificationJobModel.updateOne({ _id: job._id }, { $unset: { collectionId: 1 } });
    await CohortGroupModel.updateOne({ _id: TEST_GROUP_ID }, {
      $set: {
        "settings.emailTemplateSubject": "แจ้ง {cycleName} 081 234-5678",
        "settings.emailTemplateBody": "จ่ายผ่าน PromptPay: {promptPayId}\nเลขเดิม 081-234-5678\n{paymentUrl}",
        "settings.promptPayId": "0812345678",
        "settings.promptPayEnabled": false,
        "settings.bankTransferEnabled": true,
        "settings.bankName": "ธนาคารไทยพาณิชย์ (SCB)",
        "settings.bankAccountNumber": "1234567890",
        "settings.bankAccountName": "บัญชีกลางรุ่น 65",
      },
    });
    const sent: SendEmailInput[] = [];
    const result = await processNotificationQueue({
      send: async (input) => {
        sent.push(input);
        return { providerMessageId: "cycle-and-bank-settings" };
      },
      now: () => now,
    });

    assert.equal(result.sent, 1);
    assert.equal(sent[0].subject, "แจ้ง รอบประจำเดือน ช่องทางนี้ปิดอยู่");
    assert.doesNotMatch(sent[0].html + sent[0].text, /081-234-5678|0812345678|จ่ายผ่าน PromptPay:/);
    assert.match(sent[0].text, /123-4-56789-0/);
    assert.match(sent[0].text, /https:\/\/example\.test\/payments\/1/);
    assert.deepEqual(sent[0].attachments?.map(({ content_id }) => content_id), ["bank-logo-scb"]);
  });
});
