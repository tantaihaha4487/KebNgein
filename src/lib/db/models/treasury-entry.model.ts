import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import { TREASURY_ENTRY_STATUSES, TREASURY_ENTRY_TYPES } from "@/lib/constants";

const treasuryEntrySchema = new Schema(
  {
    groupId: { type: Schema.Types.ObjectId, ref: "CohortGroup", required: true, index: true },
    entryType: { type: String, enum: TREASURY_ENTRY_TYPES, required: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    amountSatang: { type: Number, required: true, min: 1 },
    occurredOn: { type: Date, required: true },
    note: { type: String, default: null },
    receiptFileId: { type: Schema.Types.ObjectId, default: null },
    receiptMimeType: { type: String, default: null },
    receiptFileSize: { type: Number, default: null },
    status: { type: String, enum: TREASURY_ENTRY_STATUSES, default: "active" },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    voidedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    voidedAt: { type: Date, default: null },
    voidReason: { type: String, default: null },
  },
  { timestamps: true }
);

treasuryEntrySchema.index({ groupId: 1, status: 1, occurredOn: -1 });
treasuryEntrySchema.index({ groupId: 1, entryType: 1, status: 1 });

export type TreasuryEntryDoc = InferSchemaType<typeof treasuryEntrySchema>;

export const TreasuryEntryModel: Model<TreasuryEntryDoc> =
  (models.TreasuryEntry as Model<TreasuryEntryDoc>) ||
  model<TreasuryEntryDoc>("TreasuryEntry", treasuryEntrySchema);
