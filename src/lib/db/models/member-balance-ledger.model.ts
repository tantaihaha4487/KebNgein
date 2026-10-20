import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import { BALANCE_SOURCE_TYPES } from "@/lib/constants";

const memberBalanceLedgerSchema = new Schema(
  {
    groupId: { type: Schema.Types.ObjectId, ref: "CohortGroup", required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    studentRecordId: { type: Schema.Types.ObjectId, ref: "StudentRecord", required: true },
    sourceType: { type: String, enum: BALANCE_SOURCE_TYPES, required: true },
    collectionId: { type: Schema.Types.ObjectId, ref: "Collection", default: null },
    paymentId: { type: Schema.Types.ObjectId, ref: "Payment", default: null },
    amountDeltaSatang: { type: Number, required: true },
    balanceAfterSatang: { type: Number, required: true },
    reason: { type: String, default: null },
    actorUserId: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

memberBalanceLedgerSchema.index({ groupId: 1, userId: 1, createdAt: -1 });

export type MemberBalanceLedgerDoc = InferSchemaType<typeof memberBalanceLedgerSchema>;

export const MemberBalanceLedgerModel: Model<MemberBalanceLedgerDoc> =
  (models.MemberBalanceLedger as Model<MemberBalanceLedgerDoc>) ||
  model<MemberBalanceLedgerDoc>("MemberBalanceLedger", memberBalanceLedgerSchema);
