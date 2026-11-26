import mongoose, { type Types } from "mongoose";
import { CollectionModel, PaymentModel, SlipSubmissionModel } from "@/lib/db/models";
import { computeReviewBalanceDelta } from "@/lib/billing/apply-balance";
import { syncCollectionCompletion } from "@/lib/billing/collection-completion";
import { writeLedgerEntry } from "@/lib/balance/ledger";
import { writeAuditLog } from "@/lib/audit/log";
import { notifyCreditAvailable } from "@/lib/notifications/notify-credit-available";
import { dbConnect } from "@/lib/db/connect";
import { createDeadline, type Deadline } from "@/lib/runtime/deadline";
import { paymentRevisionFilter } from "@/lib/db/payment-revision";
import { isValidPositiveAmountBaht, bahtToSatang } from "@/lib/validation/amount";
import {
  compareSlipOcr,
  DUPLICATE_SLIP_TRANSACTION,
  isSlipBankCode,
  REFERENCE_USED_WITH_OTHER_BANK,
  REFERENCE_USED_WITH_OTHER_BANK_CODE,
  isSlipTransactionReference,
  slipTransactionKey,
  type SlipTransaction,
} from "./slip-transaction";
import {
  ensureApprovedSlipTransactionIndex,
  isReferenceUsedWithOtherBank,
  readSlipQrTransaction,
} from "./slip-transaction-store";

export type PaymentApprovalAdmin = {
  id: string;
  email?: string | null;
};

export type CorrectedApprovalOcr = {
  amountBaht?: number;
  dateTime?: string;
  referenceId?: string;
};

export type ManualSlipReview = {
  confirmedBankDeposit: true;
  transaction?: SlipTransaction;
  reason?: string;
};

export type ApprovePaymentInput = {
  paymentId: Types.ObjectId | string;
  groupId: Types.ObjectId | string;
  expectedSlipSubmissionId: Types.ObjectId | string | null;
  paidAmountSatang: number;
  requireExactAmount?: boolean;
  note?: string | null;
  correctedOcr?: CorrectedApprovalOcr;
  manualSlipReview?: ManualSlipReview;
  /** The admin checked that a reference already paid under another bank code is a different transfer. */
  confirmDistinctReference?: boolean;
  admin: PaymentApprovalAdmin;
};

export type ApprovePaymentResult =
  | { ok: true; paymentId: string }
  | { ok: false; status: 400 | 404 | 409; error: string; paymentId: string; code?: typeof REFERENCE_USED_WITH_OTHER_BANK_CODE };

/**
 * The complete per-payment approval path. The status CAS is deliberately kept here so both
 * single and bulk approval have identical concurrency behavior and side effects.
 */
export async function approvePayment(input: ApprovePaymentInput): Promise<ApprovePaymentResult> {
  const paymentId = String(input.paymentId);
  const approvalConflict = (): ApprovePaymentResult => ({
    ok: false,
    status: 409,
    error: "สลิปหรือสถานะรายการเปลี่ยนไปแล้ว กรุณารีเฟรชแล้วตรวจสอบสลิปปัจจุบัน",
    paymentId,
  });
  if (!mongoose.isValidObjectId(paymentId)) {
    return { ok: false, status: 404, error: "ไม่พบรายการที่ต้องตรวจสอบ", paymentId };
  }
  if (!Number.isSafeInteger(input.paidAmountSatang) || input.paidAmountSatang <= 0) {
    return { ok: false, status: 400, error: "กรุณากรอกยอดที่จ่ายจริงให้ถูกต้อง", paymentId };
  }

  await dbConnect();
  // Confirm cohort ownership before replaying any accepted side effects. The
  // recovery routine itself derives scope from its payment for cron use, but an
  // admin request must not trigger recovery for another cohort by guessed id.
  const scopedPayment = await PaymentModel.findOne({ _id: paymentId, groupId: input.groupId }, { _id: 1 });
  if (!scopedPayment) {
    return { ok: false, status: 404, error: "ไม่พบรายการที่ต้องตรวจสอบ", paymentId };
  }
  await recoverPendingApproval(paymentId);
  const payment = await PaymentModel.findOne({ _id: paymentId, groupId: input.groupId });
  if (!payment) {
    return { ok: false, status: 404, error: "ไม่พบรายการที่ต้องตรวจสอบ", paymentId };
  }
  if (payment.status !== "pending_review") {
    // A concurrent approval can finish recovery (including clearing
    // pendingApproval) before this request reads the payment. The status CAS
    // below is still the authority, but this request no longer reaches it; if
    // the exact slip it attempted is now paid, report the same lost-race
    // conflict as a failed CAS rather than a stale-state 400.
    if (payment.status === "paid" &&
        String(payment.activeSlipSubmissionId ?? "") === String(input.expectedSlipSubmissionId ?? "")) {
      return approvalConflict();
    }
    return { ok: false, status: 400, error: "รายการนี้ไม่ได้อยู่ในสถานะรอตรวจสอบ", paymentId };
  }

  if (!input.expectedSlipSubmissionId || String(payment.activeSlipSubmissionId) !== String(input.expectedSlipSubmissionId)) {
    return approvalConflict();
  }
  const slip = await SlipSubmissionModel.findOne(
    { _id: input.expectedSlipSubmissionId, paymentId, groupId: input.groupId },
    { groupId: 1, qrTransaction: 1, gridfsFileId: 1, fileSize: 1, ocrExtractedReferenceId: 1 },
  ).lean();
  if (!slip) return approvalConflict();

  const qrTransaction = await readSlipQrTransaction(slip);
  if (input.requireExactAmount &&
      (!qrTransaction || compareSlipOcr(qrTransaction, slip.ocrExtractedReferenceId) === "mismatch")) {
    return { ok: false, status: 409, error: "กรุณาตรวจเลขรายการของสลิปนี้ก่อนอนุมัติรายตัว", paymentId };
  }

  const manual = input.manualSlipReview;
  const reason = manual?.reason?.trim() || null;
  const adminTransaction = manual?.transaction;
  if (!qrTransaction && (manual?.confirmedBankDeposit !== true || (!adminTransaction && !reason) ||
      (reason && reason.length > 1000) ||
      (adminTransaction && (!isSlipBankCode(adminTransaction.bankCode) || !isSlipTransactionReference(adminTransaction.referenceId))))) {
    return {
      ok: false,
      status: 400,
      error: "กรุณายืนยันว่าตรวจยอดเข้าแล้วและกรอกเลขรายการที่ตรวจสอบได้หรือระบุเหตุผล",
      paymentId,
    };
  }
  const transaction = qrTransaction ?? adminTransaction;
  // Advisory, not a lock: two different bank codes never collide in the unique index, so a
  // concurrent pair can still both pass. The exact-key claim below remains the guarantee.
  const confirmedDistinctReference = Boolean(transaction && input.confirmDistinctReference === true);
  if (transaction && !confirmedDistinctReference && await isReferenceUsedWithOtherBank(transaction)) {
    return {
      ok: false,
      status: 409,
      error: REFERENCE_USED_WITH_OTHER_BANK,
      code: REFERENCE_USED_WITH_OTHER_BANK_CODE,
      paymentId,
    };
  }
  if (transaction) await ensureApprovedSlipTransactionIndex();

  const approved = await PaymentModel.findOneAndUpdate(
    {
      _id: payment._id,
      groupId: payment.groupId,
      status: "pending_review",
      activeSlipSubmissionId: input.expectedSlipSubmissionId,
      pendingApproval: null,
      netAmountDueSatang: payment.netAmountDueSatang,
      ...paymentRevisionFilter(payment.mutationRevision ?? 0),
      ...(input.requireExactAmount ? {
        netAmountDueSatang: input.paidAmountSatang,
        "duplicateWarning.imageHash": { $ne: true },
        "duplicateWarning.referenceId": { $ne: true },
      } : {}),
    },
    {
      $inc: { mutationRevision: 1 },
      $set: {
        status: "paid",
        paidAmountSatang: input.paidAmountSatang,
        reviewedBy: new mongoose.Types.ObjectId(input.admin.id),
        reviewedAt: new Date(),
        adminReviewNote: input.note?.trim() || null,
        approvedSlipTransactionKey: transaction ? slipTransactionKey(transaction) : null,
        slipTransactionReview: {
          source: qrTransaction ? "qr" : adminTransaction ? "admin" : "without_reference",
          bankCode: transaction?.bankCode ?? null,
          referenceId: transaction?.referenceId ?? null,
          reason: qrTransaction ? null : reason,
          confirmedDistinctReference,
        },
        pendingApproval: {
          operationId: new mongoose.Types.ObjectId(),
          actorUserId: new mongoose.Types.ObjectId(input.admin.id),
          actorEmail: input.admin.email ?? "",
          slipSubmissionId: input.expectedSlipSubmissionId,
          paidAmountSatang: input.paidAmountSatang,
          netAmountDueSatang: payment.netAmountDueSatang,
          correctedOcr: input.correctedOcr ? {
            amountSatang: isValidPositiveAmountBaht(input.correctedOcr.amountBaht) ? bahtToSatang(input.correctedOcr.amountBaht) : null,
            dateTime: input.correctedOcr.dateTime && !Number.isNaN(Date.parse(input.correctedOcr.dateTime)) ? new Date(input.correctedOcr.dateTime) : null,
            referenceId: input.correctedOcr.referenceId?.trim() || null,
          } : null,
        },
      },
    },
    { returnDocument: "after" }
  ).catch((error: unknown) => {
    if (error instanceof mongoose.mongo.MongoServerError &&
        error.code === 11000 && error.keyPattern?.approvedSlipTransactionKey === 1) {
      return false as const;
    }
    throw error;
  });

  if (approved === false) {
    return { ok: false, status: 409, error: DUPLICATE_SLIP_TRANSACTION, paymentId };
  }

  if (!approved) {
    return approvalConflict();
  }

  await recoverPendingApproval(approved._id);
  return { ok: true, paymentId };
}

/** Finish accepted approval effects using durable identities; concurrent recovery is safe. */
export async function recoverPendingApproval(paymentId: Types.ObjectId | string): Promise<void> {
  await dbConnect();
  const payment = await PaymentModel.findById(paymentId).lean();
  const pending = payment?.pendingApproval;
  if (!payment || !pending) return;
  if (payment.status !== "paid" || payment.paidAmountSatang !== pending.paidAmountSatang ||
      payment.netAmountDueSatang !== pending.netAmountDueSatang ||
      String(payment.activeSlipSubmissionId) !== String(pending.slipSubmissionId)) {
    throw new Error("Pending approval conflicts with payment state");
  }
  if (pending.slipSubmissionId && pending.correctedOcr) {
    await SlipSubmissionModel.updateOne(
      { _id: pending.slipSubmissionId, paymentId: payment._id, groupId: payment.groupId },
      { $set: {
        "adminCorrectedFields.amountSatang": pending.correctedOcr.amountSatang,
        "adminCorrectedFields.dateTime": pending.correctedOcr.dateTime,
        "adminCorrectedFields.referenceId": pending.correctedOcr.referenceId,
      } }
    );
  }
  const delta = computeReviewBalanceDelta(pending.netAmountDueSatang, pending.paidAmountSatang);
  // Replay the financial effect before messages and derived collection state.
  if (delta.sourceType) {
    const collection = await CollectionModel.findOne({ _id: payment.collectionId, groupId: payment.groupId }, { title: 1 }).lean();
    await writeLedgerEntry({
      operationId: pending.operationId,
      userId: payment.userId, studentRecordId: payment.studentRecordId,
      sourceType: delta.sourceType, amountDeltaSatang: delta.amountDeltaSatang,
      collectionId: payment.collectionId, paymentId: payment._id,
      reason: `ส่วนต่างจากการตรวจสอบสลิป: ${collection?.title ?? ""}`,
      actorUserId: pending.actorUserId,
    });
  }
  await syncCollectionCompletion(payment.collectionId, {
    userId: String(pending.actorUserId), email: pending.actorEmail,
  });
  await writeAuditLog({
    operationId: pending.operationId,
    actorUserId: String(pending.actorUserId), actorEmail: pending.actorEmail,
    groupId: payment.groupId,
    category: "payment", action: "approved", entityType: "Payment", entityId: payment._id,
    metadata: {
      paidAmountSatang: pending.paidAmountSatang,
      netAmountDueSatang: pending.netAmountDueSatang,
      balanceDeltaSatang: delta.amountDeltaSatang,
      ...(payment.slipTransactionReview && {
        slipTransactionSource: payment.slipTransactionReview.source,
        ...(payment.slipTransactionReview.reason && { slipTransactionReason: payment.slipTransactionReview.reason }),
        ...(payment.slipTransactionReview.confirmedDistinctReference && { confirmedDistinctReference: true }),
      }),
    },
  });
  if (delta.sourceType === "overpayment") {
    await notifyCreditAvailable(payment.userId, { operationId: pending.operationId });
  }
  await PaymentModel.updateOne(
    { _id: payment._id, groupId: payment.groupId, "pendingApproval.operationId": pending.operationId },
    { $set: { pendingApproval: null } }
  );
}

/** Bounded daily recovery, independent of the original admin's current session. */
export async function recoverPendingApprovals(deadline: Deadline = createDeadline()) {
  await dbConnect();
  let attempted = 0;
  let recovered = 0;
  let failed = 0;
  let afterId: Types.ObjectId | undefined;
  while (!deadline.expired()) {
    const payments = await PaymentModel.find(
      { pendingApproval: { $ne: null }, ...(afterId ? { _id: { $gt: afterId } } : {}) },
      { pendingApproval: 1 }
    ).sort({ _id: 1 }).limit(25).lean();
    if (payments.length === 0) break;
    for (const payment of payments) {
      if (deadline.expired()) break;
      afterId = payment._id;
      attempted++;
      try {
        await recoverPendingApproval(payment._id);
        const current = await PaymentModel.findById(payment._id, { pendingApproval: 1 }).lean();
        if (String(current?.pendingApproval?.operationId) !== String(payment.pendingApproval?.operationId)) recovered++;
        else failed++;
      } catch { failed++; }
    }
  }
  return { attempted, recovered, failed, skippedForBudget: deadline.expired() };
}
