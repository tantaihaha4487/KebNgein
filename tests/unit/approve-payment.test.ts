import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { approvePayment } from "@/lib/billing/approve-payment";
import { AuditLogModel, CollectionModel, PaymentModel } from "@/lib/db/models";
import { clearCollections, connectTestDb, disconnectTestDb, TEST_GROUP_ID } from "../setup/test-db";

describe("approvePayment", () => {
  before(connectTestDb);
  after(disconnectTestDb);
  beforeEach(() => clearCollections("collections", "payments", "auditlogs"));

  async function makePendingPayment() {
    const collection = await CollectionModel.create({
      groupId: TEST_GROUP_ID,
      type: "urgent",
      title: "ค่ากิจกรรมทดสอบ",
      amountPerMemberSatang: 10000,
      dueDate: new Date("2026-12-31T00:00:00.000Z"),
      status: "active",
      memberSnapshot: [],
    });
    const payment = await PaymentModel.create({
      groupId: TEST_GROUP_ID,
      collectionId: collection._id,
      userId: new mongoose.Types.ObjectId(),
      studentRecordId: new mongoose.Types.ObjectId(),
      originalAmountSatang: 10000,
      balanceAppliedSatang: 0,
      netAmountDueSatang: 10000,
      status: "pending_review",
    });
    return { collection, payment };
  }

  const admin = { id: new mongoose.Types.ObjectId().toString(), email: "admin@ubu.ac.th" };

  test("approves an exact amount and writes one audit row without a ledger delta", async () => {
    const { payment } = await makePendingPayment();
    const result = await approvePayment({
      paymentId: payment._id,
      groupId: TEST_GROUP_ID,
      expectedSlipSubmissionId: payment.activeSlipSubmissionId ?? null,
      paidAmountSatang: 10000,
      admin,
    });

    assert.deepEqual(result, { ok: true, paymentId: String(payment._id) });
    assert.equal((await PaymentModel.findById(payment._id).lean())?.status, "paid");
    assert.equal(await AuditLogModel.countDocuments({ entityType: "Payment", action: "approved" }), 1);
  });

  test("cannot approve a replacement slip using the previously reviewed slip id", async () => {
    const { payment } = await makePendingPayment();
    const oldSlip = new mongoose.Types.ObjectId();
    const newSlip = new mongoose.Types.ObjectId();
    await PaymentModel.updateOne({ _id: payment._id }, { $set: { activeSlipSubmissionId: newSlip } });
    const result = await approvePayment({ paymentId: payment._id, groupId: TEST_GROUP_ID, expectedSlipSubmissionId: oldSlip, paidAmountSatang: 10000, admin });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.status, 409);
    assert.equal((await PaymentModel.findById(payment._id).lean())?.status, "pending_review");
    assert.equal(await AuditLogModel.countDocuments({ action: "approved" }), 0);
  });

  test("bulk exact-amount approval refuses a newly flagged duplicate", async () => {
    const { payment } = await makePendingPayment();
    await PaymentModel.updateOne({ _id: payment._id }, { $set: { "duplicateWarning.imageHash": true } });
    const result = await approvePayment({ paymentId: payment._id, groupId: TEST_GROUP_ID, expectedSlipSubmissionId: payment.activeSlipSubmissionId ?? null, paidAmountSatang: 10000, requireExactAmount: true, admin });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.status, 409);
    assert.equal((await PaymentModel.findById(payment._id).lean())?.status, "pending_review");
  });

  test("losing concurrent approval returns the CAS conflict and has no second audit", async () => {
    const { payment } = await makePendingPayment();
    const results = await Promise.all([
      approvePayment({ paymentId: payment._id, groupId: TEST_GROUP_ID, expectedSlipSubmissionId: payment.activeSlipSubmissionId ?? null, paidAmountSatang: 10000, admin }),
      approvePayment({ paymentId: payment._id, groupId: TEST_GROUP_ID, expectedSlipSubmissionId: payment.activeSlipSubmissionId ?? null, paidAmountSatang: 10000, admin }),
    ]);

    assert.equal(results.filter((result) => result.ok).length, 1);
    assert.equal(results.filter((result) => !result.ok && result.status === 409).length, 1);
    assert.equal(await AuditLogModel.countDocuments({ entityType: "Payment", action: "approved" }), 1);
  });
});
