import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { enqueueManualResend } from "@/lib/notifications/enqueue";
import { CollectionModel, NotificationJobModel, PaymentModel, UserModel } from "@/lib/db/models";
import { clearCollections, connectTestDb, disconnectTestDb, TEST_GROUP_ID } from "../setup/test-db";

describe("enqueueManualResend", () => {
  before(connectTestDb);
  after(disconnectTestDb);
  beforeEach(() => clearCollections("notificationjobs", "collections", "payments", "users"));

  test("uses the reserved manual_resend type without collection notice dedup", async () => {
    const studentRecordId = new mongoose.Types.ObjectId();
    const user = await UserModel.create({
      groupId: TEST_GROUP_ID,
      googleId: new mongoose.Types.ObjectId().toString(),
      email: "resend@ubu.ac.th",
      name: "สมาชิกทดสอบ",
      status: "active",
      studentRecordId,
    });
    const collection = await CollectionModel.create({
      groupId: TEST_GROUP_ID,
      type: "urgent",
      title: "ค่าทดสอบ",
      amountPerMemberSatang: 10000,
      dueDate: new Date("2026-12-31T00:00:00.000Z"),
      status: "active",
      memberSnapshot: [],
    });
    const payment = await PaymentModel.create({
      groupId: TEST_GROUP_ID,
      collectionId: collection._id,
      userId: user._id,
      studentRecordId,
      originalAmountSatang: 10000,
      netAmountDueSatang: 10000,
      status: "unpaid",
    });

    await enqueueManualResend({
      groupId: TEST_GROUP_ID,
      paymentId: payment._id,
      collectionId: collection._id,
      recipientUserId: user._id,
      recipientEmail: user.email,
      templateData: {
        memberName: user.name,
        collectionTitle: collection.title,
        reason: "ทดสอบ",
        dueDate: collection.dueDate.toISOString(),
        originalAmountSatang: 10000,
        balanceAppliedSatang: 0,
        netAmountDueSatang: 10000,
        studentId: "65000000001",
        paymentUrl: "https://example.test/payments/1",
      },
    });

    const job = await NotificationJobModel.findOne({}).lean();
    assert.equal(job?.type, "manual_resend");
    assert.equal(job?.recipientEmail, user.email);
  });
});
