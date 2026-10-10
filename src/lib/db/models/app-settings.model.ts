import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import { DEFAULT_CYCLE_SEND_TIME, TIMEZONE } from "@/lib/constants";

export const APP_SETTINGS_ID = "app-settings";

export const DEFAULT_EMAIL_SUBJECT =
  "เก็บเงิน: {collectionTitle} จำนวน {netAmountDue} บาท";

export const DEFAULT_EMAIL_BODY = `สวัสดี {memberName}

มีรายการเก็บเงินใหม่: {collectionTitle}

ยอดเรียกเก็บรอบนี้: {originalAmount} บาท
ใช้เครดิต: {creditApplied} บาท
ยอดค้างจากรอบก่อน: {carriedDebt} บาท
ยอดที่ต้องจ่าย: {netAmountDue} บาท

กำหนดจ่ายภายใน: {dueDate}
เหตุผล: {reason}

จ่ายผ่าน PromptPay: {promptPayId}
เปิดหน้าจ่ายเงินและอัปโหลดสลิปได้ที่: {paymentUrl}

จ่ายแล้วอย่าลืมอัปโหลดสลิปในระบบนะ
ขอบคุณมาก`;

/**
 * Bodies shipped as the default in earlier versions. A settings doc still holding one
 * of these verbatim has never been edited by an admin, so `getSettings()` upgrades it
 * in place to `DEFAULT_EMAIL_BODY` — the schema `default` only ever applies at insert,
 * and some of these packed credit and carried debt into a single ambiguous
 * "{balanceApplied}" line. Others are earlier wording of the split breakdown.
 * An admin's own wording is never touched.
 */
export const LEGACY_DEFAULT_EMAIL_BODIES: readonly string[] = [
  `สวัสดี {memberName}

มีรายการเก็บเงินใหม่: {collectionTitle}

ยอดเรียกเก็บรอบนี้: {originalAmount} บาท
หักด้วยเครดิตคงเหลือของคุณ: {creditApplied} บาท
บวกด้วยยอดค้างชำระยกมาจากรอบก่อน: {carriedDebt} บาท
รวมยอดที่ต้องจ่ายครั้งนี้: {netAmountDue} บาท

กำหนดจ่ายภายใน: {dueDate}
เหตุผล: {reason}

จ่ายผ่าน PromptPay: {promptPayId}
เปิดหน้าจ่ายเงินและอัปโหลดสลิปได้ที่: {paymentUrl}

จ่ายแล้วอย่าลืมอัปโหลดสลิปในระบบนะ
ขอบคุณมาก`,
  `สวัสดี {memberName}

มีรายการเก็บเงินใหม่: {collectionTitle}
ยอดตั้งต้น: {originalAmount} บาท
ยอดปรับจากเครดิต/ยอดค้าง: {balanceApplied} บาท
ยอดที่ต้องจ่าย: {netAmountDue} บาท
กำหนดจ่ายภายใน: {dueDate}

เหตุผล: {reason}

จ่ายผ่าน PromptPay: {promptPayId}
เปิดหน้าจ่ายเงินและอัปโหลดสลิปได้ที่: {paymentUrl}

จ่ายแล้วอย่าลืมอัปโหลดสลิปในระบบนะ
ขอบคุณมาก`,
];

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
    // Default true so an existing install keeps sending the moment a cycle runs, which is
    // what every collection notice did before defaultCycleSendTime was wired to anything.
    sendCycleNoticesInstantly: { type: Boolean, default: true },
    defaultCycleSendTime: { type: String, default: DEFAULT_CYCLE_SEND_TIME },
    timezone: { type: String, default: TIMEZONE },
    appDisplayName: { type: String, default: "KebNgein" },
    treasuryOpeningBalanceSatang: { type: Number, default: 0 },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true, _id: false }
);

export type AppSettingsDoc = InferSchemaType<typeof appSettingsSchema>;

export const AppSettingsModel: Model<AppSettingsDoc> =
  (models.AppSettings as Model<AppSettingsDoc>) ||
  model<AppSettingsDoc>("AppSettings", appSettingsSchema);
