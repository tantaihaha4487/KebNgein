import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";

const qrTransactionSchema = new Schema({
  bankCode: { type: String, required: true },
  referenceId: { type: String, required: true },
}, { _id: false });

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

export type SlipSubmissionDoc = InferSchemaType<typeof slipSubmissionSchema>;

export const SlipSubmissionModel: Model<SlipSubmissionDoc> =
  (models.SlipSubmission as Model<SlipSubmissionDoc>) ||
  model<SlipSubmissionDoc>("SlipSubmission", slipSubmissionSchema);
