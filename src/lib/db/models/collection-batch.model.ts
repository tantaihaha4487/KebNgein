import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";

const collectionBatchSchema = new Schema(
  {
    title: { type: String, required: true, trim: true },
    reason: { type: String, required: true, trim: true },
    amountPerMemberSatang: { type: Number, required: true, min: 1 },
    dueDate: { type: Date, required: true },
    groupIds: { type: [{ type: Schema.Types.ObjectId, ref: "CohortGroup" }], required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

export type CollectionBatchDoc = InferSchemaType<typeof collectionBatchSchema>;

export const CollectionBatchModel: Model<CollectionBatchDoc> =
  (models.CollectionBatch as Model<CollectionBatchDoc>) || model<CollectionBatchDoc>("CollectionBatch", collectionBatchSchema);
