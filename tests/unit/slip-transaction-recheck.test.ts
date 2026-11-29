import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import sharp from "sharp";
import { parseBackfillArgs, runSlipTransactionBackfill } from "@/lib/billing/backfill-slip-transactions";
import { decodeStoredSlip } from "@/lib/billing/slip-transaction-store";
import { CollectionModel, PaymentModel, SlipSubmissionModel } from "@/lib/db/models";
import { deleteSlipFile, uploadSlipFile } from "@/lib/storage/gridfs";
import { makeSlipQrImage } from "../setup/slip-qr-fixture";
import { clearCollections, connectTestDb, disconnectTestDb, TEST_GROUP_ID } from "../setup/test-db";

async function makeCornerSlipImage(bankCode: string, referenceId: string): Promise<Buffer> {
  const width = 1080;
  const height = 2400;
  const qrSize = 160;
  const pad = Math.round(width * 0.05);
  const bgSvg = Buffer.from(
    `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
      <rect width="100%" height="100%" fill="#f8fafc"/>
      <rect x="0" y="0" width="100%" height="100" fill="#0f766e"/>
    </svg>`
  );
  const baseQr = await makeSlipQrImage(bankCode, referenceId);
  const qrResized = await sharp(baseQr).resize(qrSize, qrSize).png().toBuffer();
  return sharp(bgSvg)
    .composite([{ input: qrResized, left: width - qrSize - pad, top: height - qrSize - Math.round(height * 0.08) }])
    .jpeg({ quality: 60 })
    .toBuffer();
}

test("parseBackfillArgs accepts --apply and --recheck-null in any order and rejects duplicates/unknowns", () => {
  assert.deepEqual(parseBackfillArgs([]), { apply: false, recheckNull: false });
  assert.deepEqual(parseBackfillArgs(["--apply"]), { apply: true, recheckNull: false });
  assert.deepEqual(parseBackfillArgs(["--recheck-null"]), { apply: false, recheckNull: true });
  assert.deepEqual(parseBackfillArgs(["--apply", "--recheck-null"]), { apply: true, recheckNull: true });
  assert.deepEqual(parseBackfillArgs(["--recheck-null", "--apply"]), { apply: true, recheckNull: true });
  assert.throws(() => parseBackfillArgs(["--apply", "--apply"]));
  assert.throws(() => parseBackfillArgs(["--recheck-null", "--recheck-null"]));
  assert.throws(() => parseBackfillArgs(["--unknown"]));
});

describe("backfill --recheck-null", () => {
  before(connectTestDb);
  after(disconnectTestDb);
  beforeEach(() => clearCollections("collections", "payments", "slipsubmissions"));

  const uploadedFileIds: mongoose.Types.ObjectId[] = [];

  async function seedPaymentWithSlip(opts: {
    status: "pending_review" | "paid";
    qrTransaction: { bankCode: string; referenceId: string } | null;
    image: Buffer;
    slipTransactionReview?: { source: "without_reference"; reason: string } | null;
  }) {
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
      status: opts.status,
      slipTransactionReview: opts.slipTransactionReview ?? null,
    });
    const fileId = await uploadSlipFile(opts.image, "slip.jpg", "image/jpeg");
    uploadedFileIds.push(fileId);
    const slip = await SlipSubmissionModel.create({
      groupId: TEST_GROUP_ID,
      paymentId: payment._id,
      userId: payment.userId,
      gridfsFileId: fileId,
      fileHash: `hash-${fileId.toString()}`,
      mimeType: "image/jpeg",
      fileSize: opts.image.length,
      submittedPaidAmountSatang: 10000,
      qrTransaction: opts.qrTransaction,
    });
    payment.activeSlipSubmissionId = slip._id;
    await payment.save();
    return { payment, slip };
  }

  test("decodeStoredSlip skips qrTransaction: null by default and re-decodes when recheckNull is true", async () => {
    const image = await makeCornerSlipImage("004", "recheck0001");
    const { slip } = await seedPaymentWithSlip({ status: "pending_review", qrTransaction: null, image });
    try {
      assert.equal(await decodeStoredSlip(slip.toObject()), null);
      assert.deepEqual(await decodeStoredSlip(slip.toObject(), { recheckNull: true }), {
        bankCode: "004",
        referenceId: "recheck0001",
      });
    } finally {
      await Promise.all(uploadedFileIds.splice(0).map((id) => deleteSlipFile(id)));
    }
  });

  test("recheck-null recovers cached null slips on apply while keeping dry-run non-mutating and preserving manual reviews", async () => {
    const pendingImg = await makeCornerSlipImage("004", "pendingRecheck01");
    const paidUnreviewedImg = await makeCornerSlipImage("004", "paidRecheck02");
    const paidManualImg = await makeCornerSlipImage("004", "manualRecheck03");

    const pending = await seedPaymentWithSlip({ status: "pending_review", qrTransaction: null, image: pendingImg });
    const paidUnreviewed = await seedPaymentWithSlip({ status: "paid", qrTransaction: null, image: paidUnreviewedImg });
    const paidManual = await seedPaymentWithSlip({
      status: "paid",
      qrTransaction: null,
      image: paidManualImg,
      slipTransactionReview: { source: "without_reference", reason: "ตรวจกับแอปธนาคารแล้ว" },
    });

    try {
      // Default backfill skips cached null slips.
      const defaultDry = await runSlipTransactionBackfill({ apply: false, recheckNull: false });
      assert.equal(defaultDry.recheckedNull, 0);
      assert.equal(defaultDry.recoveredFromNull, 0);
      assert.equal(defaultDry.newKeys, 0);

      // Recheck dry-run reports recoveries without mutating DB.
      const recheckDry = await runSlipTransactionBackfill({ apply: false, recheckNull: true });
      assert.equal(recheckDry.recheckNull, true);
      assert.equal(recheckDry.recheckedNull, 3);
      assert.equal(recheckDry.recoveredFromNull, 3);
      assert.equal(recheckDry.newKeys, 1);
      assert.equal((await SlipSubmissionModel.findById(pending.slip._id).lean())?.qrTransaction, null);

      // Simulated scan failure leaves cached null untouched.
      const failedSummary = await runSlipTransactionBackfill(
        { apply: true, recheckNull: true },
        { decodeSlip: async () => undefined },
      );
      assert.equal(failedSummary.scanFailed, 3);
      assert.equal((await SlipSubmissionModel.findById(pending.slip._id).lean())?.qrTransaction, null);

      // Recheck apply updates slip qrTransaction and unreviewed paid key, preserving manual review.
      const recheckApply = await runSlipTransactionBackfill({ apply: true, recheckNull: true });
      assert.equal(recheckApply.recoveredFromNull, 3);
      assert.equal(recheckApply.newKeys, 1);

      assert.deepEqual((await SlipSubmissionModel.findById(pending.slip._id).lean())?.qrTransaction, {
        bankCode: "004",
        referenceId: "pendingRecheck01",
      });
      const updatedPaid = await PaymentModel.findById(paidUnreviewed.payment._id).lean();
      assert.equal(updatedPaid?.approvedSlipTransactionKey, "004:paidRecheck02");
      assert.deepEqual(updatedPaid?.slipTransactionReview, {
        source: "qr",
        bankCode: "004",
        referenceId: "paidRecheck02",
        reason: null,
        confirmedDistinctReference: false,
      });

      const preservedManual = await PaymentModel.findById(paidManual.payment._id).lean();
      assert.equal(preservedManual?.approvedSlipTransactionKey, null);
      assert.deepEqual(preservedManual?.slipTransactionReview, {
        source: "without_reference",
        bankCode: null,
        referenceId: null,
        reason: "ตรวจกับแอปธนาคารแล้ว",
        confirmedDistinctReference: false,
      });
    } finally {
      await Promise.all(uploadedFileIds.splice(0).map((id) => deleteSlipFile(id)));
    }
  });
});
