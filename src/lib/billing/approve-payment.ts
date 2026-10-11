import mongoose, { type Types } from "mongoose";
import { CollectionModel, PaymentModel, SlipSubmissionModel } from "@/lib/db/models";
import { computeReviewBalanceDelta } from "@/lib/billing/apply-balance";
import { syncCollectionCompletion } from "@/lib/billing/collection-completion";
import { writeLedgerEntry } from "@/lib/balance/ledger";
import { writeAuditLog } from "@/lib/audit/log";
import { notifyCreditAvailable } from "@/lib/notifications/notify-credit-available";
import { dbConnect } from "@/lib/db/connect";
import { isValidPositiveAmountBaht, bahtToSatang } from "@/lib/validation/amount";

export type PaymentApprovalAdmin = {
  id: string;
  email?: string | null;
};

export type CorrectedApprovalOcr = {
  amountBaht?: number;
  dateTime?: string;
  referenceId?: string;
};

export type ApprovePaymentInput = {
  paymentId: Types.ObjectId | string;
  expectedSlipSubmissionId: Types.ObjectId | string | null;
  paidAmountSatang: number;
  requireExactAmount?: boolean;
  note?: string | null;
  correctedOcr?: CorrectedApprovalOcr;
  admin: PaymentApprovalAdmin;
};

export type ApprovePaymentResult =
  | { ok: true; paymentId: string }
  | { ok: false; status: 400 | 404 | 409; error: string; paymentId: string };

/**
 * The complete per-payment approval path. The status CAS is deliberately kept here so both
 * single and bulk approval have identical concurrency behavior and side effects.
 */
export async function approvePayment(input: ApprovePaymentInput): Promise<ApprovePaymentResult> {
  const paymentId = String(input.paymentId);
  if (!mongoose.isValidObjectId(paymentId)) {
    return { ok: false, status: 404, error: "ไม่พบรายการที่ต้องตรวจสอบ", paymentId };
  }
  if (!Number.isSafeInteger(input.paidAmountSatang) || input.paidAmountSatang <= 0) {
    return { ok: false, status: 400, error: "กรุณากรอกยอดที่จ่ายจริงให้ถูกต้อง", paymentId };
  }

  await dbConnect();
  const payment = await PaymentModel.findById(paymentId);
  if (!payment) {
    return { ok: false, status: 404, error: "ไม่พบรายการที่ต้องตรวจสอบ", paymentId };
  }
  if (payment.status !== "pending_review") {
    return { ok: false, status: 400, error: "รายการนี้ไม่ได้อยู่ในสถานะรอตรวจสอบ", paymentId };
  }

  const approved = await PaymentModel.findOneAndUpdate(
    {
      _id: payment._id,
      status: "pending_review",
      activeSlipSubmissionId: input.expectedSlipSubmissionId,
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
      },
    },
    { returnDocument: "after" }
  );

  if (!approved) {
    return {
      ok: false,
      status: 409,
      error: "สลิปหรือสถานะรายการเปลี่ยนไปแล้ว กรุณารีเฟรชแล้วตรวจสอบสลิปปัจจุบัน",
      paymentId,
    };
  }

  // Apply OCR corrections only after the CAS, so a losing request cannot alter the winner's slip.
  if (approved.activeSlipSubmissionId && input.correctedOcr) {
    const corrected = input.correctedOcr;
    await SlipSubmissionModel.findByIdAndUpdate(approved.activeSlipSubmissionId, {
      $set: {
        "adminCorrectedFields.amountSatang": isValidPositiveAmountBaht(corrected.amountBaht)
          ? bahtToSatang(corrected.amountBaht)
          : null,
        "adminCorrectedFields.dateTime":
          corrected.dateTime && !Number.isNaN(Date.parse(corrected.dateTime)) ? new Date(corrected.dateTime) : null,
        "adminCorrectedFields.referenceId": corrected.referenceId?.trim() || null,
      },
    });
  }

  // Computed from the CAS winner, not the earlier read. Apply-credit cannot change a payment while
  // it is pending_review, so this returned document is the authoritative amount for this approval.
  const delta = computeReviewBalanceDelta(approved.netAmountDueSatang, input.paidAmountSatang);

  await syncCollectionCompletion(approved.collectionId, {
    userId: input.admin.id,
    email: input.admin.email ?? "",
  });

  if (delta.sourceType) {
    const collection = await CollectionModel.findById(approved.collectionId, { title: 1 }).lean();
    await writeLedgerEntry({
      userId: approved.userId,
      studentRecordId: approved.studentRecordId,
      sourceType: delta.sourceType,
      amountDeltaSatang: delta.amountDeltaSatang,
      collectionId: approved.collectionId,
      paymentId: approved._id,
      reason: `ส่วนต่างจากการตรวจสอบสลิป: ${collection?.title ?? ""}`,
      actorUserId: input.admin.id,
    });

    if (delta.sourceType === "overpayment") {
      await notifyCreditAvailable(approved.userId);
    }
  }

  await writeAuditLog({
    actorUserId: input.admin.id,
    actorEmail: input.admin.email ?? "",
    category: "payment",
    action: "approved",
    entityType: "Payment",
    entityId: approved._id,
    metadata: {
      paidAmountSatang: input.paidAmountSatang,
      netAmountDueSatang: approved.netAmountDueSatang,
      balanceDeltaSatang: delta.amountDeltaSatang,
    },
  });

  return { ok: true, paymentId };
}
