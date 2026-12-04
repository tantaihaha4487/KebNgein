import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import {
  EXTERNAL_SLIP_PROVIDERS,
  EXTERNAL_VERIFICATION_STATUSES,
  FIELD_MATCH_STATUSES,
} from "@/lib/slip-verification/types";

const qrTransactionSchema = new Schema({
  bankCode: { type: String, required: true },
  referenceId: { type: String, required: true },
}, { _id: false });

const externalVerificationSchema = new Schema(
  {
    provider: {
      type: String,
      enum: EXTERNAL_SLIP_PROVIDERS.filter((p) => p !== "none"),
      required: true,
    },
    status: { type: String, enum: EXTERNAL_VERIFICATION_STATUSES, required: true },
    checkedAt: { type: Date, required: true },
    verifiedAmountSatang: { type: Number, default: null },
    receiverName: { type: String, default: null },
    receiverAccount: { type: String, default: null },
    senderName: { type: String, default: null },
    sendingBank: { type: String, default: null },
    receivingBank: { type: String, default: null },
    transRef: { type: String, default: null },
    transDateTime: { type: Date, default: null },
    amountMatch: { type: String, enum: FIELD_MATCH_STATUSES, default: "unavailable" },
    receiverMatch: { type: String, enum: FIELD_MATCH_STATUSES, default: "unavailable" },
    errorCode: { type: String, default: null },
    errorMessage: { type: String, default: null },
  },
  { _id: false }
);

const pendingExternalVerificationSchema = new Schema(
  {
    enqueuedAt: { type: Date, required: true },
    nextAttemptAt: { type: Date, required: true },
    leaseUntil: { type: Date, default: null },
    claimToken: { type: String, default: null },
    attempts: { type: Number, default: 0 },
  },
  { _id: false }
);

const slipSubmissionSchema = new Schema(
  {
    groupId: { type: Schema.Types.ObjectId, ref: "CohortGroup", required: true, index: true },
    paymentId: { type: Schema.Types.ObjectId, ref: "Payment", required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    gridfsFileId: { type: Schema.Types.ObjectId, required: true },
    fileHash: { type: String, required: true, index: true },
    mimeType: { type: String, required: true },
    fileSize: { type: Number, required: true },
    submittedPaidAmountSatang: { type: Number, required: true },
    memberNote: { type: String, default: null },
    ocrRawText: { type: String, default: null },
    ocrExtractedAmountSatang: { type: Number, default: null },
    ocrExtractedDateTime: { type: Date, default: null },
    ocrExtractedReferenceId: { type: String, default: null },
    ocrExtractedReceiverText: { type: String, default: null },
    qrTransaction: { type: qrTransactionSchema, default: undefined },
    externalVerification: { type: externalVerificationSchema, default: undefined },
    externalVerificationEnqueuedAt: { type: Date, default: null },
    pendingExternalVerification: { type: pendingExternalVerificationSchema, select: false, default: undefined },
    supersededAt: { type: Date, default: null },
    supersededBy: { type: Schema.Types.ObjectId, ref: "SlipSubmission", default: null },
    adminCorrectedFields: {
      amountSatang: { type: Number, default: null },
      dateTime: { type: Date, default: null },
      referenceId: { type: String, default: null },
    },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

slipSubmissionSchema.index(
  { "pendingExternalVerification.nextAttemptAt": 1, _id: 1 },
  { partialFilterExpression: { "pendingExternalVerification.nextAttemptAt": { $exists: true } } },
);

export type SlipSubmissionDoc = InferSchemaType<typeof slipSubmissionSchema>;

export const SlipSubmissionModel: Model<SlipSubmissionDoc> =
  (models.SlipSubmission as Model<SlipSubmissionDoc>) ||
  model<SlipSubmissionDoc>("SlipSubmission", slipSubmissionSchema);
