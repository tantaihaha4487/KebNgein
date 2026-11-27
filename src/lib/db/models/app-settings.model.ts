import { productMessages } from "@/i18n/messages/th/common/product";

import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import { TIMEZONE } from "@/lib/constants";

export const APP_SETTINGS_ID = "app-settings";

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
    appDisplayName: { type: String, default: productMessages.shortName },
    // Shown to people who cannot get in (closed cohort, disabled account); empty hides it.
    supportContact: { type: String, default: "" },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true, _id: false }
);

export type AppSettingsDoc = InferSchemaType<typeof appSettingsSchema>;

export const AppSettingsModel: Model<AppSettingsDoc> =
  (models.AppSettings as Model<AppSettingsDoc>) ||
  model<AppSettingsDoc>("AppSettings", appSettingsSchema);
