import type { Types } from "mongoose";
import { writeAuditLog } from "@/lib/audit/log";
import { getCohortById } from "@/lib/cohorts";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel, SlipSubmissionModel, type PaymentDoc } from "@/lib/db/models";
import { enqueueAdminSlipSubmittedNotice } from "@/lib/notifications/enqueue";

type PaymentScope = Pick<PaymentDoc, "groupId" | "collectionId" | "userId"> & { _id: Types.ObjectId };
type PendingEffects = NonNullable<PaymentDoc["pendingSlipUploadEffects"]>;
const RETRY_DELAY_MS = 5 * 60_000;

/** Every effect can be repeated after a partial write or when another worker is processing it. */
export async function flushSlipUploadEffects(
  payment: PaymentScope,
  pending: PendingEffects,
): Promise<boolean> {
  const scope = { _id: payment._id, groupId: payment.groupId, userId: payment.userId };
  const effectFilter = { ...scope, "pendingSlipUploadEffects.slipId": pending.slipId };
  try {
    if (pending.previousSlipId) {
      await SlipSubmissionModel.updateOne(
        { _id: pending.previousSlipId, paymentId: payment._id, groupId: payment.groupId },
        {
          $set: { supersededAt: pending.occurredAt, supersededBy: pending.slipId },
          $unset: { pendingExternalVerification: 1 },
        }
      );
      await SlipSubmissionModel.updateOne(
        {
          _id: pending.previousSlipId,
          paymentId: payment._id,
          groupId: payment.groupId,
          "externalVerification.status": "pending",
        },
        {
          $unset: { externalVerification: 1 },
        }
      );
    }
    if (pending.enqueueExternalVerification) {
      await SlipSubmissionModel.updateOne(
        {
          _id: pending.slipId,
          paymentId: payment._id,
          groupId: payment.groupId,
          supersededAt: null,
          "externalVerification.status": "pending",
          externalVerificationEnqueuedAt: null,
        },
        {
          $set: {
            externalVerificationEnqueuedAt: pending.occurredAt,
            pendingExternalVerification: {
              enqueuedAt: pending.occurredAt,
              nextAttemptAt: pending.occurredAt,
              leaseUntil: null,
              claimToken: null,
              attempts: 0,
            },
          },
        }
      );
    }
    await writeAuditLog({
      operationId: pending.slipId,
      occurredAt: pending.occurredAt,
      actorUserId: String(payment.userId),
      actorEmail: pending.actorEmail ?? "",
      groupId: payment.groupId,
      category: "payment",
      action: pending.isReplacement ? "slip_replaced" : "slip_submitted",
      entityType: "Payment",
      entityId: payment._id,
      metadata: {
        slipSubmissionId: String(pending.slipId),
        submittedPaidAmountSatang: pending.amountSatang,
        duplicateWarning: pending.duplicateWarning,
        replacedSlipSubmissionId: pending.previousSlipId ? String(pending.previousSlipId) : null,
      },
    });

    const noticeFilter = {
      ...effectFilter,
      status: "pending_review" as const,
      "pendingSlipReview.initialSlipSubmissionId": pending.reviewWindowId,
      "pendingSlipReview.adminNoticeQueued": false,
    };
    if (await PaymentModel.exists(noticeFilter)) {
      const [collection, cohort] = await Promise.all([
        CollectionModel.findOne(
          { _id: payment.collectionId, groupId: payment.groupId, status: { $ne: "cancelled" } },
          { title: 1 },
        ).lean(),
        getCohortById(payment.groupId),
      ]);
      if (collection) {
        const appUrl = process.env.APP_URL ?? "";
        await enqueueAdminSlipSubmittedNotice({
          groupId: payment.groupId,
          paymentId: payment._id,
          collectionId: payment.collectionId,
          templateData: {
            memberName: pending.memberName ?? "",
            collectionTitle: collection.title,
            submittedPaidAmountSatang: pending.amountSatang,
            reviewUrl: `${appUrl}${cohort ? `/admin/${cohort.cohortCode}/payments/${payment._id}` : "/admin"}`,
            reviewWindowId: String(pending.reviewWindowId),
          },
        });
        await PaymentModel.updateOne(noticeFilter, {
          $set: { "pendingSlipReview.adminNoticeQueued": true },
        }, { timestamps: false });
      }
    }
    await PaymentModel.updateOne(effectFilter, { $unset: { pendingSlipUploadEffects: 1 } }, { timestamps: false });
    return true;
  } catch {
    await PaymentModel.updateOne(effectFilter, {
      $max: { "pendingSlipUploadEffects.nextAttemptAt": new Date(Date.now() + RETRY_DELAY_MS) },
    }, { timestamps: false }).catch(() => undefined);
    return false;
  }
}

export async function processSlipUploadEffects(now = new Date()) {
  await dbConnect();
  const rows = await PaymentModel.find(
    { "pendingSlipUploadEffects.nextAttemptAt": { $lte: now } },
    { groupId: 1, collectionId: 1, userId: 1 },
  ).select("+pendingSlipUploadEffects").sort({ "pendingSlipUploadEffects.nextAttemptAt": 1, _id: 1 })
    .limit(20).lean();
  let delivered = 0;
  let deferred = 0;
  for (const payment of rows) {
    if (!payment.pendingSlipUploadEffects) continue;
    if (await flushSlipUploadEffects(payment, payment.pendingSlipUploadEffects)) delivered++;
    else deferred++;
  }
  return { delivered, deferred };
}
