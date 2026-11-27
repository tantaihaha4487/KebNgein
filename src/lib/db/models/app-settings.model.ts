import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import { TIMEZONE } from "@/lib/constants";
import { SLIP_VERIFY_POLICIES, SLIP_VERIFY_PROVIDERS } from "@/lib/slip-verification/types";

export const APP_SETTINGS_ID = "app-settings";

const slipVerificationSettingsSchema = new Schema(
  {
    enabled: { type: Boolean, default: false },
    provider: { type: String, enum: SLIP_VERIFY_PROVIDERS, default: "none" },
    policy: { type: String, enum: SLIP_VERIFY_POLICIES, default: "assist_fail_open" },
    autoApproveExactMatch: { type: Boolean, default: false },
    timeoutMs: { type: Number, default: 5000 },
    branchId: { type: String, default: "" },
    customUrl: { type: String, default: "" },
    customAuthHeader: { type: String, default: "Authorization" },
    encryptedApiKey: { type: String, default: null },
    apiKeyLast4: { type: String, default: "" },
    lastTestedAt: { type: Date, default: null },
    lastTestOk: { type: Boolean, default: null },
    lastTestMessage: { type: String, default: null },
  },
  { _id: false }
);

const appSettingsSchema = new Schema(
  {
    _id: { type: String, default: APP_SETTINGS_ID },
    currentAcademicYear: {
      type: Number,
      default: () => Number(new Intl.DateTimeFormat("en", { year: "numeric", timeZone: TIMEZONE }).format(new Date())) + 543,
    },
    emailSendingEnabled: { type: Boolean, default: false },
    ocrEnabled: { type: Boolean, default: true },
    automaticCyclesEnabled: { type: Boolean, default: true },
    timezone: { type: String, default: TIMEZONE },
    appDisplayName: { type: String, default: "KebNgein" },
    // Shown to people who cannot get in (closed cohort, disabled account); empty hides it.
    supportContact: { type: String, default: "" },
    slipVerification: { type: slipVerificationSettingsSchema, default: () => ({}) },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true, _id: false }
);

export type AppSettingsDoc = InferSchemaType<typeof appSettingsSchema>;

export const AppSettingsModel: Model<AppSettingsDoc> =
  (models.AppSettings as Model<AppSettingsDoc>) ||
  model<AppSettingsDoc>("AppSettings", appSettingsSchema);
