import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import { DEFAULT_DUE_IN_DAYS } from "@/lib/constants";

const billingCycleSchema = new Schema(
  {
    groupId: { type: Schema.Types.ObjectId, ref: "CohortGroup", required: true, index: true },
    name: { type: String, required: true },
    collectionTitleTemplate: { type: String, required: true },
    amountSatang: { type: Number, required: true, min: 1 },
    intervalDays: { type: Number, required: true, min: 1 },
    startDate: { type: Date, required: true },
    dueInDays: { type: Number, required: true, default: DEFAULT_DUE_IN_DAYS },
    description: { type: String, default: null },
    active: { type: Boolean, default: true },
    lastRunAt: { type: Date, default: null },
    nextRunAt: { type: Date, required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

billingCycleSchema.index({ groupId: 1, active: 1, nextRunAt: 1 });

export type BillingCycleDoc = InferSchemaType<typeof billingCycleSchema>;

export const BillingCycleModel: Model<BillingCycleDoc> =
  (models.BillingCycle as Model<BillingCycleDoc>) ||
  model<BillingCycleDoc>("BillingCycle", billingCycleSchema);
