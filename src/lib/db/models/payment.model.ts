import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import { PAYMENT_STATUSES } from "@/lib/constants";

export const APPROVED_SLIP_TRANSACTION_INDEX = {
  name: "unique_approved_slip_transaction",
  unique: true,
  partialFilterExpression: { approvedSlipTransactionKey: { $type: "string" as const } },
  collation: { locale: "simple" },
};

const transactionReviewSchema = new Schema({
  source: { type: String, enum: ["qr", "admin", "without_reference"], required: true },
  bankCode: { type: String, default: null },
  referenceId: { type: String, default: null },
  reason: { type: String, default: null },
  confirmedDistinctReference: { type: Boolean, default: false },
}, { _id: false });

const pendingApprovalSchema = new Schema({
  operationId: { type: Schema.Types.ObjectId, required: true },
  actorUserId: { type: Schema.Types.ObjectId, required: true },
  actorEmail: { type: String, default: "" },
  slipSubmissionId: { type: Schema.Types.ObjectId, default: null },
  paidAmountSatang: { type: Number, required: true },
  netAmountDueSatang: { type: Number, required: true },
  correctedOcr: { type: new Schema({
    amountSatang: { type: Number, default: null },
    dateTime: { type: Date, default: null },
    referenceId: { type: String, default: null },
  }, { _id: false }), default: null },
}, { _id: false });

const pendingSlipReviewSchema = new Schema({
  initialSlipSubmissionId: { type: Schema.Types.ObjectId, required: true },
  uploadCount: { type: Number, required: true },
  // Undefined for pending windows that predate durable notice retries.
  adminNoticeQueued: Boolean,
}, { _id: false });

const pendingSlipUploadEffectsSchema = new Schema({
  slipId: { type: Schema.Types.ObjectId, required: true },
  previousSlipId: { type: Schema.Types.ObjectId, default: null },
  reviewWindowId: { type: Schema.Types.ObjectId, required: true },
  isReplacement: { type: Boolean, required: true },
  actorEmail: { type: String, default: "" },
  memberName: { type: String, default: "" },
  amountSatang: { type: Number, required: true },
  duplicateWarning: { type: new Schema({
    imageHash: Boolean,
    referenceId: Boolean,
  }, { _id: false }), required: true },
  enqueueExternalVerification: { type: Boolean, default: false },
  occurredAt: { type: Date, required: true },
  nextAttemptAt: { type: Date, required: true },
}, { _id: false });

const paymentSchema = new Schema(
  {
    groupId: { type: Schema.Types.ObjectId, ref: "CohortGroup", required: true, index: true },
    collectionId: { type: Schema.Types.ObjectId, ref: "Collection", required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    studentRecordId: { type: Schema.Types.ObjectId, ref: "StudentRecord", required: true },
    originalAmountSatang: { type: Number, required: true },
    balanceAppliedSatang: { type: Number, default: 0 },
    mutationRevision: { type: Number, default: 0 },
    cancellationReversalOperationId: { type: Schema.Types.ObjectId, default: null },
    cancellationReversalCollectionOperationId: { type: Schema.Types.ObjectId, default: null },
    cancellationReversalPending: { type: Boolean, default: false },
    cancellationReversedAt: { type: Date, default: null },
    lastBalanceOperationId: { type: Schema.Types.ObjectId, default: null },
    balanceInitializationPending: { type: Boolean, default: false },
    retroactive: { type: Boolean, default: false },
    pendingApproval: { type: pendingApprovalSchema, default: null },
    approvedSlipTransactionKey: { type: String, default: null },
    slipTransactionReview: { type: transactionReviewSchema, default: null },
    netAmountDueSatang: { type: Number, required: true },
    paidAmountSatang: { type: Number, default: 0 },
    status: { type: String, enum: PAYMENT_STATUSES, default: "unpaid" },
    activeSlipSubmissionId: {
      type: Schema.Types.ObjectId,
      ref: "SlipSubmission",
      default: null,
    },
    pendingSlipReview: { type: pendingSlipReviewSchema, default: null },
    pendingSlipUploadEffects: { type: pendingSlipUploadEffectsSchema, select: false },
    duplicateWarning: {
      imageHash: { type: Boolean, default: false },
      referenceId: { type: Boolean, default: false },
    },
    reviewedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    reviewedAt: { type: Date, default: null },
    rejectionReason: { type: String, default: null },
    adminReviewNote: { type: String, default: null },
  },
  { timestamps: true }
);

paymentSchema.index({ groupId: 1, collectionId: 1, userId: 1 }, { unique: true });
paymentSchema.index({ groupId: 1, userId: 1, status: 1 });
paymentSchema.index({ approvedSlipTransactionKey: 1 }, APPROVED_SLIP_TRANSACTION_INDEX);
paymentSchema.index(
  { "slipTransactionReview.referenceId": 1 },
  {
    name: "approved_slip_reference",
    partialFilterExpression: { "slipTransactionReview.referenceId": { $type: "string" } },
    collation: { locale: "simple" },
  },
);

paymentSchema.index(
  { "pendingSlipUploadEffects.nextAttemptAt": 1, _id: 1 },
  { partialFilterExpression: { "pendingSlipUploadEffects.nextAttemptAt": { $exists: true } } },
);

export type PaymentDoc = InferSchemaType<typeof paymentSchema>;

export const PaymentModel: Model<PaymentDoc> =
  (models.Payment as Model<PaymentDoc>) || model<PaymentDoc>("Payment", paymentSchema);
