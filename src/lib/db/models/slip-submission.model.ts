import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";

const apiVerificationSchema = new Schema(
  {
    provider: { type: String, default: null },
    status: {
      type: String,
      enum: ["verified", "mismatch", "not_found", "skipped", "error", null],
      default: null,
    },
    verifiedAmountSatang: { type: Number, default: null },
    verifiedAt: { type: Date, default: null },
    transTimestamp: { type: Date, default: null },
    receiverMatched: {
      type: String,
      enum: ["matched", "mismatch", "unknown", null],
      default: null,
    },
    amountMatched: { type: Boolean, default: null },
    mismatchReasons: { type: [String], default: [] },
    providerRef: { type: String, default: null },
    errorMessage: { type: String, default: null },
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
    qrSendingBank: { type: String, default: null },
    qrTransRef: { type: String, default: null },
    qrRawPayload: { type: String, default: null },
    isActiveForDedup: { type: Boolean, default: true },
    apiVerification: { type: apiVerificationSchema, default: null },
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
  { qrSendingBank: 1, qrTransRef: 1 },
  {
    unique: true,
    partialFilterExpression: {
      isActiveForDedup: true,
      qrSendingBank: { $type: "string" },
      qrTransRef: { $type: "string" },
    },
  }
);

export type SlipSubmissionDoc = InferSchemaType<typeof slipSubmissionSchema>;

export const SlipSubmissionModel: Model<SlipSubmissionDoc> =
  (models.SlipSubmission as Model<SlipSubmissionDoc>) ||
  model<SlipSubmissionDoc>("SlipSubmission", slipSubmissionSchema);
