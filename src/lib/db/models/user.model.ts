import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import { USER_ROLES, USER_STATUSES } from "@/lib/constants";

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
