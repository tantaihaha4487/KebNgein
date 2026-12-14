import { createHash } from "node:crypto";
import mongoose, { type Types } from "mongoose";
import { getSettings } from "@/lib/settings/get-settings";
import { dbConnect } from "@/lib/db/connect";
import { NotificationJobModel, UserModel } from "@/lib/db/models";
import { isDuplicateKeyError } from "@/lib/db/duplicate-key-error";

export type CollectionNoticeTemplateData = {
  memberName: string;
  collectionTitle: string;
  cycleName?: string;
  reason: string;
  dueDate: string; // ISO string — formatted to Asia/Bangkok at send time (Phase 7).
  originalAmountSatang: number;
  balanceAppliedSatang: number;
  netAmountDueSatang: number;
  studentId: string;
  paymentUrl: string;
};

export type EnqueueCollectionNoticeInput = {
  groupId: Types.ObjectId | string;
  paymentId: Types.ObjectId | string;
  collectionId: Types.ObjectId | string;
  recipientUserId: Types.ObjectId | string;
  recipientEmail: string;
  templateData: CollectionNoticeTemplateData;
  /**
   * When the queue is allowed to claim this job. Defaults to now (send at the next
   * process-notifications tick); a recurring collection passes the admin's configured
   * send time so a cycle generated at 01:00 doesn't email everyone at 01:00.
   */
  scheduledFor?: Date;
};

/**
 * Enqueues a `collection_notice` NotificationJob for a payment. At send time the
 * queue reads the collection's confirmed destination (or the cohort settings for
 * legacy bills), and uses the current email template and system display name.
 *
 * The unique partial index on {paymentId, type:"collection_notice"} is the
 * real dedup guard — a duplicate-key error here just means a job already
 * exists for this payment, which is fine to swallow.
 */
export async function enqueueCollectionNotice(input: EnqueueCollectionNoticeInput): Promise<boolean> {
  await dbConnect();
  try {
    await NotificationJobModel.create({
      groupId: input.groupId,
      type: "collection_notice",
      recipientEmail: input.recipientEmail,
      recipientUserId: input.recipientUserId,
      collectionId: input.collectionId,
      paymentId: input.paymentId,
      templateData: input.templateData,
      scheduledFor: input.scheduledFor ?? new Date(),
    });
    return true;
  } catch (err) {
    if (isDuplicateKeyError(err)) return false;
    throw err;
  }
}

export type EnqueueManualResendInput = {
  groupId: Types.ObjectId | string;
  paymentId: Types.ObjectId | string;
  collectionId: Types.ObjectId | string;
  recipientUserId: Types.ObjectId | string;
  recipientEmail: string;
  templateData: CollectionNoticeTemplateData;
};

/** Requirement §19.3/§15.2: enqueue a deliberate resend without touching collection_notice dedup. */
export async function enqueueManualResend(input: EnqueueManualResendInput): Promise<void> {
  await dbConnect();
  await NotificationJobModel.create({
    groupId: input.groupId,
    type: "manual_resend",
    recipientEmail: input.recipientEmail,
    recipientUserId: input.recipientUserId,
    collectionId: input.collectionId,
    paymentId: input.paymentId,
    templateData: input.templateData,
    scheduledFor: new Date(),
  });
}

export type PaymentRejectedTemplateData = {
  memberName: string;
  collectionTitle: string;
  rejectionReason: string;
  paymentUrl: string;
};

export type EnqueuePaymentRejectedNoticeInput = {
  groupId: Types.ObjectId | string;
  paymentId: Types.ObjectId | string;
  collectionId: Types.ObjectId | string;
  recipientUserId: Types.ObjectId | string;
  recipientEmail: string;
  templateData: PaymentRejectedTemplateData;
};

/** Requirement §17.5: notify the member their slip was rejected, with the reason. */
export async function enqueuePaymentRejectedNotice(input: EnqueuePaymentRejectedNoticeInput): Promise<void> {
  await dbConnect();
  await NotificationJobModel.create({
    groupId: input.groupId,
    type: "payment_rejected",
    recipientEmail: input.recipientEmail,
    recipientUserId: input.recipientUserId,
    collectionId: input.collectionId,
    paymentId: input.paymentId,
    templateData: input.templateData,
    scheduledFor: new Date(),
  });
}

export type CreditAvailableTemplateData = {
  memberName: string;
  balanceSatang: number;
  openPayments: { collectionTitle: string; netAmountDueSatang: number }[];
  paymentUrl: string;
};

export type EnqueueCreditAvailableNoticeInput = {
  groupId: Types.ObjectId | string;
  operationId?: Types.ObjectId | string;
  recipientUserId: Types.ObjectId | string;
  recipientEmail: string;
  templateData: CreditAvailableTemplateData;
};

/**
 * Requirement §18.6: tell a member their credit can be spent on an outstanding payment.
 * Fired when credit *arrives* (approved overpayment or admin adjustment) while something is
 * still open — never at collection creation, where §18.3 has already exhausted the credit
 * and the remaining spendable amount is always zero.
 *
 * Credit can arrive more than once for a member. Durable callers supply a distinct
 * logical operation id per arrival, backed by the job's unique primary key.
 */
export async function enqueueCreditAvailableNotice(
  input: EnqueueCreditAvailableNoticeInput
): Promise<void> {
  await dbConnect();
  const row = {
    groupId: input.groupId,
    type: "credit_available" as const,
    recipientEmail: input.recipientEmail,
    recipientUserId: input.recipientUserId,
    templateData: input.templateData,
    scheduledFor: new Date(),
  };
  if (!input.operationId) {
    await NotificationJobModel.create(row);
    return;
  }
  const id = new mongoose.Types.ObjectId(String(input.operationId));
  try {
    await NotificationJobModel.updateOne({ _id: id }, { $setOnInsert: row }, { upsert: true });
  } catch (error) {
    if (!isDuplicateKeyError(error)) throw error;
  }
  const stored = await NotificationJobModel.findById(id, { type: 1, recipientUserId: 1, groupId: 1 }).lean();
  if (!stored || stored.type !== "credit_available" || String(stored.recipientUserId) !== String(input.recipientUserId) || String(stored.groupId) !== String(input.groupId)) {
    throw new Error("Notification operation id was reused for different input");
  }
}

export type AdminSlipSubmittedTemplateData = {
  memberName: string;
  collectionTitle: string;
  submittedPaidAmountSatang: number;
  reviewUrl: string;
  reviewWindowId?: string; // Absent on notices queued before review windows were tracked.
};

export type EnqueueAdminSlipSubmittedNoticeInput = {
  groupId: Types.ObjectId | string;
  paymentId: Types.ObjectId | string;
  collectionId: Types.ObjectId | string;
  templateData: AdminSlipSubmittedTemplateData;
};

/**
 * Requirement §17.6: notify all active admins that a member submitted a slip. Whether this
 * actually sends is governed by CohortGroup.settings.adminSlipEmailsEnabled, checked at send time
 * (Phase 7). Recipients (which admins exist right now) are saved at enqueue time.
 */
export async function enqueueAdminSlipSubmittedNotice(input: EnqueueAdminSlipSubmittedNoticeInput): Promise<void> {
  await dbConnect();

  let admins = await UserModel.find(
    { groupId: input.groupId, isGroupAdmin: true, status: "active" },
    { email: 1 }
  ).lean();
  if (admins.length === 0) {
    admins = await UserModel.find({ isSuperAdmin: true, status: "active" }, { email: 1 }).lean();
  }
  const outcomes = await Promise.allSettled(admins.map(async (admin) => {
    const now = new Date();
    const row = {
      groupId: input.groupId,
      type: "admin_slip_submitted" as const,
      recipientEmail: admin.email,
      recipientUserId: admin._id,
      collectionId: input.collectionId,
      paymentId: input.paymentId,
      templateData: input.templateData,
      scheduledFor: now,
    };
    const reviewWindowId = input.templateData.reviewWindowId;
    if (!reviewWindowId) {
      await NotificationJobModel.create(row);
      return;
    }

    // The mandatory MongoDB _id index also protects installations with autoIndex disabled.
    // Only the initial insert can set delivery state or replace the saved recipient.
    const key = JSON.stringify([
      "admin-slip-submitted", String(row.groupId), String(row.paymentId), reviewWindowId, String(admin._id),
    ]);
    const id = new mongoose.Types.ObjectId(createHash("sha256").update(key).digest("hex").slice(0, 24));
    const filter = {
      _id: id,
      groupId: row.groupId,
      paymentId: row.paymentId,
      recipientUserId: row.recipientUserId,
      type: row.type,
      "templateData.reviewWindowId": reviewWindowId,
    };
    try {
      await NotificationJobModel.updateOne(
        filter,
        { $setOnInsert: { ...row, createdAt: now, updatedAt: now } },
        { upsert: true, timestamps: false },
      );
    } catch (error) {
      if (!isDuplicateKeyError(error) || !await NotificationJobModel.exists(filter)) throw error;
    }
  }));
  const failed = outcomes.find((outcome) => outcome.status === "rejected");
  if (failed) throw failed.reason;
}

// The winning transition allocates the job's unique key, even for repeated identical decisions.
export async function enqueueStudentReview(user: {
  _id: Types.ObjectId;
  studentReviewId?: Types.ObjectId | null;
  email: string;
  status: string;
}) {
  try {
    if (!user.studentReviewId || !(await getSettings()).studentReviewEmailsEnabled) return;
    await NotificationJobModel.create({
      _id: user.studentReviewId,
      type: "student_review",
      groupId: null,
      recipientUserId: user._id,
      recipientEmail: user.email,
      templateData: { status: user.status },
    });
  } catch (error) {
    if (!isDuplicateKeyError(error)) console.error("Could not queue student review email");
  }
}
