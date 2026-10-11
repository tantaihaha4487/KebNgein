import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import { BALANCE_SOURCE_TYPES, USER_ROLES, USER_STATUSES } from "@/lib/constants";

// Written atomically with the balance delta. A retry can finish the ledger insert
// without guessing whether the cache update happened before a process stopped.
const creditPaymentEffectSchema = new Schema({
  expectedNetAmountDueSatang: { type: Number, required: true },
  expectedBalanceAppliedSatang: { type: Number, required: true },
  expectedMutationRevision: { type: Number, required: true },
}, { _id: false });

const pendingBalanceEntrySchema = new Schema({
  ledgerId: { type: Schema.Types.ObjectId, required: true },
  creditPaymentEffect: { type: creditPaymentEffectSchema, default: null },
  actorEmail: { type: String, default: "" },
  initializationPaymentId: { type: Schema.Types.ObjectId, default: null },
  studentRecordId: { type: Schema.Types.ObjectId, required: true },
  sourceType: { type: String, enum: BALANCE_SOURCE_TYPES, required: true },
  amountDeltaSatang: { type: Number, required: true },
  collectionId: { type: Schema.Types.ObjectId, default: null },
  paymentId: { type: Schema.Types.ObjectId, default: null },
  reason: { type: String, default: null },
  actorUserId: { type: Schema.Types.ObjectId, default: null },
}, { _id: false });

const userSchema = new Schema(
  {
    googleId: { type: String, required: true, unique: true, index: true },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    emailVerified: { type: Boolean, default: false },
    name: { type: String, required: true },
    image: { type: String },
    role: { type: String, enum: USER_ROLES, default: "member" },
    status: { type: String, enum: USER_STATUSES, default: "onboarding" },
    studentRecordId: {
      type: Schema.Types.ObjectId,
      ref: "StudentRecord",
      default: null,
      index: true,
    },
    submittedStudentId: { type: String, default: null },
    rejectionReason: { type: String, default: null },
    balanceSatang: { type: Number, default: 0 },
    balanceRevision: { type: Number, default: 0 },
    pendingBalanceEntry: { type: pendingBalanceEntrySchema, default: null },
    isMockUser: { type: Boolean, default: false },
    pdpaConsentAt: { type: Date, default: null },
    pdpaConsentVersion: { type: String, default: null },
    lastLoginAt: { type: Date, default: null },
  },
  { timestamps: true }
);

userSchema.index({ status: 1, role: 1 });

export type UserDoc = InferSchemaType<typeof userSchema>;

export const UserModel: Model<UserDoc> =
  (models.User as Model<UserDoc>) || model<UserDoc>("User", userSchema);
