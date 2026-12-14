import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import { BALANCE_SOURCE_TYPES, SUPER_ADMIN_SOURCES, USER_STATUSES } from "@/lib/constants";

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
  groupId: { type: Schema.Types.ObjectId, ref: "CohortGroup", required: true },
  sourceType: { type: String, enum: BALANCE_SOURCE_TYPES, required: true },
  amountDeltaSatang: { type: Number, required: true },
  collectionId: { type: Schema.Types.ObjectId, default: null },
  paymentId: { type: Schema.Types.ObjectId, default: null },
  reason: { type: String, default: null },
  actorUserId: { type: Schema.Types.ObjectId, default: null },
}, { _id: false });

const pendingRetroactiveBillingSchema = new Schema({
  groupId: { type: Schema.Types.ObjectId, ref: "CohortGroup", required: true },
  source: { type: String, enum: ["self_onboarding", "admin_approve", "admin_link"], required: true },
  actorUserId: { type: String, default: null },
  actorEmail: { type: String, default: "" },
  enrolledAt: { type: Date, required: true },
  nextAttemptAt: { type: Date, required: true },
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
    isSuperAdmin: { type: Boolean, default: false },
    superAdminSource: { type: String, enum: [...SUPER_ADMIN_SOURCES, null], default: null },
    isGroupAdmin: { type: Boolean, default: false },
    groupId: { type: Schema.Types.ObjectId, ref: "CohortGroup", default: null, index: true },
    status: { type: String, enum: USER_STATUSES, default: "onboarding" },
    studentRecordId: {
      type: Schema.Types.ObjectId,
      ref: "StudentRecord",
      default: null,
      index: true,
    },
    submittedStudentId: { type: String, default: null },
    submittedCohortCode: { type: String, default: null },
    studentReviewId: { type: Schema.Types.ObjectId, default: null },
    rejectionReason: { type: String, default: null },
    balanceSatang: { type: Number, default: 0 },
    balanceRevision: { type: Number, default: 0 },
    pendingBalanceEntry: { type: pendingBalanceEntrySchema, default: null },
    pendingRetroactiveBilling: { type: pendingRetroactiveBillingSchema, default: null },
    isMockUser: { type: Boolean, default: false },
    pdpaConsentAt: { type: Date, default: null },
    pdpaConsentVersion: { type: String, default: null },
    lastLoginAt: { type: Date, default: null },
  },
  { timestamps: true }
);

userSchema.index({ status: 1, isSuperAdmin: 1, isGroupAdmin: 1 });
userSchema.index(
  { "pendingRetroactiveBilling.nextAttemptAt": 1, _id: 1 },
  { partialFilterExpression: { pendingRetroactiveBilling: { $type: "object" } } },
);

export type UserDoc = InferSchemaType<typeof userSchema>;

export const UserModel: Model<UserDoc> =
  (models.User as Model<UserDoc>) || model<UserDoc>("User", userSchema);
