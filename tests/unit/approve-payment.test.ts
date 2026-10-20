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

  test("approval that reads after a concurrent approval recovered returns the CAS conflict", async () => {
    const { payment } = await makePendingPayment();
    const model = PaymentModel as unknown as { findOne: (...args: unknown[]) => unknown };
    const originalMethod = model.findOne;
    const originalFindOne = originalMethod.bind(PaymentModel);

    let releaseRead!: () => void;
    const readGate = new Promise<void>((resolve) => { releaseRead = resolve; });
    let signalBlockedRead!: () => void;
    const blockedRead = new Promise<void>((resolve) => { signalBlockedRead = resolve; });
    let didBlockRead = false;

    model.findOne = (...args) => {
      const [filter, projection] = args as [Record<string, unknown> | undefined, unknown?];
      // Only the cohort-scoped status read (it carries groupId); findById inside
      // recovery also routes through findOne and must stay untouched.
      if (!didBlockRead && projection === undefined && filter?.groupId !== undefined && String(filter?._id) === String(payment._id)) {
        didBlockRead = true;
        signalBlockedRead();
        return (async () => {
          await readGate;
          return originalFindOne(...args);
        })();
      }
      return originalFindOne(...args);
    };

    try {
      // Hold this request after its initial recovery check but before it reads
      // status. The second request can then approve and finish recovery first.
      const losingRequest = approvePayment({
        paymentId: payment._id,
        groupId: TEST_GROUP_ID,
        expectedSlipSubmissionId: payment.activeSlipSubmissionId ?? null,
        paidAmountSatang: 10000,
        admin,
      });
      await blockedRead;

      const winningResult = await approvePayment({
        paymentId: payment._id,
        groupId: TEST_GROUP_ID,
        expectedSlipSubmissionId: payment.activeSlipSubmissionId ?? null,
        paidAmountSatang: 10000,
        admin,
      });
      releaseRead();
      const losingResult = await losingRequest;

      assert.deepEqual(winningResult, { ok: true, paymentId: String(payment._id) });
      assert.deepEqual(losingResult, {
        ok: false,
        status: 409,
        error: "สลิปหรือสถานะรายการเปลี่ยนไปแล้ว กรุณารีเฟรชแล้วตรวจสอบสลิปปัจจุบัน",
        paymentId: String(payment._id),
      });
      assert.equal(await AuditLogModel.countDocuments({ entityType: "Payment", action: "approved" }), 1);
    } finally {
      releaseRead();
      model.findOne = originalMethod;
    }
  });
});
