import { dbModelsCohortGroupModelMessages as messages } from "@/i18n/messages/th/email/db";

import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import { DEFAULT_CYCLE_SEND_TIME } from "@/lib/constants";

export const DEFAULT_EMAIL_SUBJECT = messages.defaultSubject;

export const DEFAULT_EMAIL_BODY = messages.defaultBody;

/** Previously shipped defaults are upgraded only when the stored body matches exactly. */
export const LEGACY_DEFAULT_EMAIL_BODIES: readonly string[] = [
  "สวัสดี {memberName}\n\nมีรายการเก็บเงินใหม่: {collectionTitle}\n\nยอดเรียกเก็บรอบนี้: {originalAmount} บาท\nใช้เครดิต: {creditApplied} บาท\nยอดค้างจากรอบก่อน: {carriedDebt} บาท\nยอดที่ต้องจ่าย: {netAmountDue} บาท\n\nกำหนดจ่ายภายใน: {dueDate}\nเหตุผล: {reason}\n\nจ่ายผ่าน PromptPay: {promptPayId}\nเปิดหน้าจ่ายเงินและอัปโหลดสลิปได้ที่: {paymentUrl}\n\nจ่ายแล้วอย่าลืมอัปโหลดสลิปในระบบนะ\nขอบคุณมาก",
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

const cohortSettingsSchema = new Schema(
  {
    settingsRevision: { type: Number, default: 0 },
    promptPayEnabled: { type: Boolean, default: false },
    promptPayId: { type: String, default: "" },
    promptPayRecipientName: { type: String, default: "", trim: true, maxlength: 100 },
    bankTransferEnabled: { type: Boolean, default: false },
    bankName: { type: String, default: "", trim: true, maxlength: 100 },
    bankAccountNumber: { type: String, default: "" },
    bankAccountName: { type: String, default: "", trim: true, maxlength: 100 },
    emailTemplateSubject: { type: String, default: DEFAULT_EMAIL_SUBJECT },
    emailTemplateBody: { type: String, default: DEFAULT_EMAIL_BODY },
    includeAdminsInCollections: { type: Boolean, default: true },
    adminSlipEmailsEnabled: { type: Boolean, default: false },
    // Existing installs exposed an immediate-send switch in addition to the specified time.
    sendCycleNoticesInstantly: { type: Boolean, default: true },
    defaultCycleSendTime: { type: String, default: DEFAULT_CYCLE_SEND_TIME },
    // Urgent collection forms prefill today's date; admins can still choose another date.
    defaultUrgentDueBehavior: { type: String, default: "today" },
    treasuryOpeningBalanceSatang: { type: Number, default: 0 },
  },
  { _id: false }
);

const settingsAuditEntrySchema = new Schema({
  operationId: { type: Schema.Types.ObjectId, required: true },
  action: { type: String, required: true },
  metadata: { type: Schema.Types.Mixed, required: true },
}, { _id: false });

const pendingSettingsAuditSchema = new Schema({
  batchId: { type: Schema.Types.ObjectId, required: true },
  actorUserId: { type: Schema.Types.ObjectId, required: true },
  actorEmail: { type: String, default: "" },
  occurredAt: { type: Date, required: true },
  nextAttemptAt: { type: Date, required: true },
  entries: { type: [settingsAuditEntrySchema], required: true },
}, { _id: false });

const cohortGroupSchema = new Schema(
  {
    cohortCode: {
      type: String,
      required: true,
      unique: true,
      match: /^\d{2}$/,
      immutable: true,
    },
    nickname: { type: String, trim: true, default: null },
    status: { type: String, enum: ["active", "archived"], default: "active", index: true },
    archivedAt: { type: Date, default: null },
    archivedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    settings: { type: cohortSettingsSchema, default: () => ({}) },
    pendingSettingsAudit: { type: pendingSettingsAuditSchema, select: false, default: undefined },
  },
  { timestamps: true }
);

cohortGroupSchema.index(
  { "pendingSettingsAudit.nextAttemptAt": 1, _id: 1 },
  { partialFilterExpression: { "pendingSettingsAudit.nextAttemptAt": { $exists: true } } },
);

export type CohortSettingsDoc = InferSchemaType<typeof cohortSettingsSchema>;
export type CohortGroupDoc = InferSchemaType<typeof cohortGroupSchema>;

export const CohortGroupModel: Model<CohortGroupDoc> =
  (models.CohortGroup as Model<CohortGroupDoc>) || model<CohortGroupDoc>("CohortGroup", cohortGroupSchema);
