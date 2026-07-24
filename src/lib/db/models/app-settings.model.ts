import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import { DEFAULT_CYCLE_SEND_TIME, TIMEZONE } from "@/lib/constants";

export const APP_SETTINGS_ID = "app-settings";

const DEFAULT_EMAIL_SUBJECT =
  "เก็บเงิน: {collectionTitle} จำนวน {netAmountDue} บาท";

const DEFAULT_EMAIL_BODY = `สวัสดี {memberName}

มีรายการเก็บเงินใหม่: {collectionTitle}
ยอดตั้งต้น: {originalAmount} บาท
ยอดปรับจากเครดิต/ยอดค้าง: {balanceApplied} บาท
ยอดที่ต้องจ่าย: {netAmountDue} บาท
กำหนดจ่ายภายใน: {dueDate}

เหตุผล: {reason}

จ่ายผ่าน PromptPay: {promptPayId}
เปิดหน้าจ่ายเงินและอัปโหลดสลิปได้ที่: {paymentUrl}

จ่ายแล้วอย่าลืมอัปโหลดสลิปในระบบนะ
ขอบคุณมาก`;

const appSettingsSchema = new Schema(
  {
    _id: { type: String, default: APP_SETTINGS_ID },
    promptPayId: { type: String, default: "" },
    emailTemplateSubject: { type: String, default: DEFAULT_EMAIL_SUBJECT },
    emailTemplateBody: { type: String, default: DEFAULT_EMAIL_BODY },
    includeAdminsInCollections: { type: Boolean, default: true },
    adminSlipEmailsEnabled: { type: Boolean, default: true },
    emailSendingEnabled: { type: Boolean, default: false },
    ocrEnabled: { type: Boolean, default: true },
    autoCyclesEnabled: { type: Boolean, default: true },
    defaultCycleSendTime: { type: String, default: DEFAULT_CYCLE_SEND_TIME },
    timezone: { type: String, default: TIMEZONE },
    appDisplayName: { type: String, default: "KebNgein" },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true, _id: false }
);

export type AppSettingsDoc = InferSchemaType<typeof appSettingsSchema>;

export const AppSettingsModel: Model<AppSettingsDoc> =
  (models.AppSettings as Model<AppSettingsDoc>) ||
  model<AppSettingsDoc>("AppSettings", appSettingsSchema);
