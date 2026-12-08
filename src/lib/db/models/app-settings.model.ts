import { productMessages } from "@/i18n/messages/th/common/product";

import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import { TIMEZONE } from "@/lib/constants";
import {
  EXTERNAL_SLIP_PROVIDERS,
  SLIP_VERIFICATION_TIMEOUT_DEFAULT_MS,
} from "@/lib/slip-verification/types";

export const APP_SETTINGS_ID = "app-settings";

const slipVerificationSchema = new Schema(
  {
    provider: { type: String, enum: EXTERNAL_SLIP_PROVIDERS, default: "none" },
    encryptedApiKey: { type: String, default: null },
    apiKeyMask: { type: String, default: null },
    credentialProvider: { type: String, enum: EXTERNAL_SLIP_PROVIDERS, default: null },
    credentialOrigin: { type: String, default: null },
    slipOkBranchId: { type: String, default: "" },
    customEndpointUrl: { type: String, default: "" },
    customAuthHeaderName: { type: String, default: "Authorization" },
    timeoutMs: { type: Number, default: SLIP_VERIFICATION_TIMEOUT_DEFAULT_MS },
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
    billRetroactivelyOnMemberLink: { type: Boolean, default: false },
    timezone: { type: String, default: TIMEZONE },
    appDisplayName: { type: String, default: productMessages.shortName },
    // Shown to people who cannot get in (closed cohort, disabled account); empty hides it.
    supportContact: { type: String, default: "" },
    slipVerification: { type: slipVerificationSchema, default: () => ({}) },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true, _id: false }
);

export type AppSettingsDoc = InferSchemaType<typeof appSettingsSchema>;

export const AppSettingsModel: Model<AppSettingsDoc> =
  (models.AppSettings as Model<AppSettingsDoc>) ||
  model<AppSettingsDoc>("AppSettings", appSettingsSchema);
