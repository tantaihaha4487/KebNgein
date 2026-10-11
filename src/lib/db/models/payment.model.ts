import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import { PAYMENT_STATUSES } from "@/lib/constants";

const paymentSchema = new Schema(
  {
    collectionId: { type: Schema.Types.ObjectId, ref: "Collection", required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    studentRecordId: { type: Schema.Types.ObjectId, ref: "StudentRecord", required: true },
    originalAmountSatang: { type: Number, required: true },
    balanceAppliedSatang: { type: Number, default: 0 },
    mutationRevision: { type: Number, default: 0 },
    lastBalanceOperationId: { type: Schema.Types.ObjectId, default: null },
    balanceInitializationPending: { type: Boolean, default: false },
    netAmountDueSatang: { type: Number, required: true },
    paidAmountSatang: { type: Number, default: 0 },
    status: { type: String, enum: PAYMENT_STATUSES, default: "unpaid" },
    activeSlipSubmissionId: {
      type: Schema.Types.ObjectId,
      ref: "SlipSubmission",
      default: null,
    },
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

paymentSchema.index({ collectionId: 1, userId: 1 }, { unique: true });
paymentSchema.index({ userId: 1, status: 1 });

export type PaymentDoc = InferSchemaType<typeof paymentSchema>;

export const PaymentModel: Model<PaymentDoc> =
  (models.Payment as Model<PaymentDoc>) || model<PaymentDoc>("Payment", paymentSchema);
