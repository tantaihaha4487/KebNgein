import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import { PAYMENT_DESTINATION_SOURCES } from "@/lib/payment-destination/types";
import { paymentDestinationSnapshotSchema } from "@/lib/db/models/payment-destination.schema";

const batchDestinationSchema = new Schema({
  groupId: { type: Schema.Types.ObjectId, ref: "CohortGroup", required: true },
  snapshot: { type: paymentDestinationSnapshotSchema, required: true },
}, { _id: false });

const collectionBatchSchema = new Schema(
  {
    title: { type: String, required: true, trim: true },
    reason: { type: String, required: true, trim: true },
    amountPerMemberSatang: { type: Number, required: true, min: 1 },
    dueDate: { type: Date, required: true },
    groupIds: { type: [{ type: Schema.Types.ObjectId, ref: "CohortGroup" }], required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    // Client-generated per confirmed batch, so a lost first response resumes instead of duplicating.
    requestId: { type: String },
    paymentDestinationSource: { type: String, enum: PAYMENT_DESTINATION_SOURCES },
    destinationHash: { type: String },
    // Every cohort's destination is frozen here before any collection is written. Batches
    // created before this field existed have none and keep using live cohort settings.
    destinations: { type: [batchDestinationSchema], default: undefined },
    // Cohorts whose collection has every payment initialized; a retry skips them.
    completedGroupIds: { type: [{ type: Schema.Types.ObjectId, ref: "CohortGroup" }], default: [] },
  },
  { timestamps: true }
);

collectionBatchSchema.index(
  { requestId: 1 },
  { unique: true, partialFilterExpression: { requestId: { $type: "string" } } }
);

export type CollectionBatchDoc = InferSchemaType<typeof collectionBatchSchema>;

export const CollectionBatchModel: Model<CollectionBatchDoc> =
  (models.CollectionBatch as Model<CollectionBatchDoc>) || model<CollectionBatchDoc>("CollectionBatch", collectionBatchSchema);
