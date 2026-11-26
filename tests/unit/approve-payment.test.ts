import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { approvePayment } from "@/lib/billing/approve-payment";
import { AuditLogModel, CollectionModel, PaymentModel, SlipSubmissionModel } from "@/lib/db/models";
import {
  DUPLICATE_SLIP_TRANSACTION,
  REFERENCE_USED_WITH_OTHER_BANK,
  REFERENCE_USED_WITH_OTHER_BANK_CODE,
  type SlipTransaction,
} from "@/lib/billing/slip-transaction";
import { clearCollections, connectTestDb, disconnectTestDb, TEST_GROUP_ID } from "../setup/test-db";
import { deleteSlipFile, uploadSlipFile } from "@/lib/storage/gridfs";
import { makeSlipQrImage } from "../setup/slip-qr-fixture";

describe("approvePayment", () => {
  before(connectTestDb);
  after(disconnectTestDb);
  beforeEach(() => clearCollections("collections", "payments", "auditlogs", "slipsubmissions"));

  async function makePendingPayment(
    groupId = TEST_GROUP_ID,
    qrTransaction: SlipTransaction | null = { bankCode: "004", referenceId: "000aBc123" },
  ) {
    const collection = await CollectionModel.create({
      groupId,
      type: "urgent",
      title: "ค่ากิจกรรมทดสอบ",
      amountPerMemberSatang: 10000,
      dueDate: new Date("2026-12-31T00:00:00.000Z"),
      status: "active",
      memberSnapshot: [],
    });
    const payment = await PaymentModel.create({
      groupId,
      collectionId: collection._id,
      userId: new mongoose.Types.ObjectId(),
      studentRecordId: new mongoose.Types.ObjectId(),
      originalAmountSatang: 10000,
      balanceAppliedSatang: 0,
      netAmountDueSatang: 10000,
      status: "pending_review",
    });
    const slip = await SlipSubmissionModel.create({
      groupId,
      paymentId: payment._id,
      userId: payment.userId,
      gridfsFileId: new mongoose.Types.ObjectId(),
      fileHash: "fixture",
      mimeType: "image/png",
      fileSize: 1,
      submittedPaidAmountSatang: 10000,
      qrTransaction,
    });
    payment.activeSlipSubmissionId = slip._id;
    await payment.save();
    return { collection, payment, slip };
  }

  const admin = { id: new mongoose.Types.ObjectId().toString(), email: "admin@ubu.ac.th" };

  test("reserves one approval for each exact bank reference globally, including a simultaneous bulk approval", async () => {
    const first = await makePendingPayment();
    const second = await makePendingPayment(new mongoose.Types.ObjectId());
    const results = await Promise.all([first, second].map(({ payment, slip }, index) => approvePayment({
      paymentId: payment._id,
      groupId: payment.groupId,
      expectedSlipSubmissionId: slip._id,
      paidAmountSatang: 10000,
      requireExactAmount: index === 1,
      admin,
    })));
    assert.equal(results.filter((result) => result.ok).length, 1);
    const loser = results.find((result) => !result.ok);
    assert.equal(loser?.status, 409);
    assert.equal(loser?.error, DUPLICATE_SLIP_TRANSACTION);
    assert.equal(await PaymentModel.countDocuments({ status: "paid", approvedSlipTransactionKey: "004:000aBc123" }), 1);
    assert.equal(await AuditLogModel.countDocuments({ action: "approved" }), 1);

    // Same reference under another bank code is a distinct key, but needs explicit confirmation.
    const otherBank = await makePendingPayment(TEST_GROUP_ID, { bankCode: "014", referenceId: "000aBc123" });
    const otherBankApproval = {
      paymentId: otherBank.payment._id,
      groupId: otherBank.payment.groupId,
      expectedSlipSubmissionId: otherBank.slip._id,
      paidAmountSatang: 10000,
      admin,
    };
    const flagged = await approvePayment(otherBankApproval);
    assert.equal(flagged.ok, false);
    if (!flagged.ok) {
      assert.equal(flagged.status, 409);
      assert.equal(flagged.code, REFERENCE_USED_WITH_OTHER_BANK_CODE);
      assert.equal(flagged.error, REFERENCE_USED_WITH_OTHER_BANK);
    }
    assert.equal((await PaymentModel.findById(otherBank.payment._id).lean())?.status, "pending_review");
    assert.equal((await approvePayment({ ...otherBankApproval, requireExactAmount: true })).ok, false);
    assert.equal((await approvePayment({ ...otherBankApproval, confirmDistinctReference: true })).ok, true);
    const confirmedAudit = await AuditLogModel.findOne({ entityId: otherBank.payment._id, action: "approved" }).lean();
    assert.equal(confirmedAudit?.metadata?.confirmedDistinctReference, true);

    for (const transaction of [
      { bankCode: "004", referenceId: "000abc123" },
      { bankCode: "004", referenceId: "aBc123" },
    ]) {
      const { payment, slip } = await makePendingPayment(TEST_GROUP_ID, transaction);
      const result = await approvePayment({
        paymentId: payment._id,
        groupId: payment.groupId,
        expectedSlipSubmissionId: slip._id,
        paidAmountSatang: 10000,
        admin,
      });
      assert.equal(result.ok, true);
    }
  });

  test("requires manual confirmation or a reason and checks admin references against QR keys", async () => {
    const withQr = await makePendingPayment();
    const withoutQr = await makePendingPayment(TEST_GROUP_ID, null);
    const approval = ({ payment, slip }: Awaited<ReturnType<typeof makePendingPayment>>) => ({
      paymentId: payment._id,
      groupId: payment.groupId,
      expectedSlipSubmissionId: slip._id,
      paidAmountSatang: 10000,
      admin,
    });
    await SlipSubmissionModel.updateOne(
      { _id: withQr.slip._id },
      { $set: { ocrExtractedReferenceId: "aDifferentReference" } },
    );
    const bulk = await approvePayment({ ...approval(withQr), requireExactAmount: true });
    assert.equal(bulk.ok, false);
    const qr = await approvePayment({
      ...approval(withQr),
      manualSlipReview: { confirmedBankDeposit: true, transaction: { bankCode: "004", referenceId: "ignored" } },
    });
    assert.equal(qr.ok, true);
    assert.equal((await PaymentModel.findById(withQr.payment._id).lean())?.approvedSlipTransactionKey, "004:000aBc123");

    const unconfirmed = await approvePayment(approval(withoutQr));
    assert.equal(unconfirmed.ok, false);
    if (!unconfirmed.ok) assert.equal(unconfirmed.status, 400);
    assert.equal((await approvePayment({
      ...approval(withoutQr),
      manualSlipReview: { confirmedBankDeposit: true, reason: "  " },
    })).ok, false);
    const manualDuplicate = await approvePayment({
      ...approval(withoutQr),
      manualSlipReview: { confirmedBankDeposit: true, transaction: { bankCode: "004", referenceId: "000aBc123" } },
    });
    assert.equal(manualDuplicate.ok, false);
    if (!manualDuplicate.ok) assert.equal(manualDuplicate.error, DUPLICATE_SLIP_TRANSACTION);
    // A mistyped bank code would form a fresh key; the reference match flags it instead.
    const manualOtherBank = await approvePayment({
      ...approval(withoutQr),
      manualSlipReview: { confirmedBankDeposit: true, transaction: { bankCode: "006", referenceId: "000aBc123" } },
    });
    assert.equal(manualOtherBank.ok, false);
    if (!manualOtherBank.ok) assert.equal(manualOtherBank.code, REFERENCE_USED_WITH_OTHER_BANK_CODE);

    const manual = await approvePayment({
      ...approval(withoutQr),
      manualSlipReview: { confirmedBankDeposit: true, reason: "ตรวจยอดกับแอปธนาคารแล้ว" },
    });
    assert.equal(manual.ok, true);
    assert.equal((await PaymentModel.findById(withoutQr.payment._id).lean())?.approvedSlipTransactionKey, null);
    const audit = await AuditLogModel.findOne({ entityId: withoutQr.payment._id, action: "approved" }).lean();
    assert.equal(audit?.metadata?.slipTransactionSource, "without_reference");
    assert.equal(audit?.metadata?.slipTransactionReason, "ตรวจยอดกับแอปธนาคารแล้ว");
  });

  test("decodes a slip stored before QR reading once and caches the result on the slip", async () => {
    const { payment, slip } = await makePendingPayment();
    const image = await makeSlipQrImage("004", "legacy0001");
    const fileId = await uploadSlipFile(image, "legacy.png", "image/png");
    try {
      await SlipSubmissionModel.collection.updateOne(
        { _id: slip._id },
        { $unset: { qrTransaction: "" }, $set: { gridfsFileId: fileId, fileSize: image.length } },
      );
      const result = await approvePayment({
        paymentId: payment._id,
        groupId: payment.groupId,
        expectedSlipSubmissionId: slip._id,
        paidAmountSatang: 10000,
        admin,
      });
      assert.equal(result.ok, true);
      assert.equal((await PaymentModel.findById(payment._id).lean())?.approvedSlipTransactionKey, "004:legacy0001");
      const cached = await SlipSubmissionModel.findById(slip._id).lean();
      assert.deepEqual(cached?.qrTransaction, { bankCode: "004", referenceId: "legacy0001" });
    } finally {
      await deleteSlipFile(fileId);
    }
  });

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
