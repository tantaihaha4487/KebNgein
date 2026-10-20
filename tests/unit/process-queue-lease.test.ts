import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import {
  AppSettingsModel,
  CollectionModel,
  NotificationJobModel,
  NotificationLogModel,
  PaymentModel,
  UserModel,
} from "@/lib/db/models";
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
});
