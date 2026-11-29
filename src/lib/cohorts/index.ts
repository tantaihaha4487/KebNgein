import { Types } from "mongoose";
import { dbConnect } from "@/lib/db/connect";
import {
  CohortGroupModel,
  DEFAULT_EMAIL_BODY,
  LEGACY_DEFAULT_EMAIL_BODIES,
  type CohortGroupDoc,
  type CohortSettingsDoc,
} from "@/lib/db/models";
import { DEFAULT_CYCLE_SEND_TIME } from "@/lib/constants";
import { satangToBaht } from "@/lib/validation/amount";
import { validateBankAccountSettings } from "@/lib/validation/bank-account";
import { validatePromptPayId } from "@/lib/validation/promptpay-id";
import { normalizePromptPayRecipientName } from "@/lib/validation/promptpay-recipient-name";

export type CohortView = CohortGroupDoc & { _id: Types.ObjectId };

import { deriveCohortCode } from "@/lib/cohorts/label";
export { computeYearLevel, deriveCohortCode, formatCohortLabel } from "@/lib/cohorts/label";

export async function getCohortByCode(code: string): Promise<CohortView | null> {
  await dbConnect();
  return CohortGroupModel.findOne({ cohortCode: code }).lean() as Promise<CohortView | null>;
}

export async function getCohortById(id: string | Types.ObjectId): Promise<CohortView | null> {
  if (!Types.ObjectId.isValid(String(id))) return null;
  await dbConnect();
  return CohortGroupModel.findById(id).lean() as Promise<CohortView | null>;
}

export async function listCohorts(
  options: { includeArchived?: boolean } = {}
): Promise<CohortView[]> {
  await dbConnect();
  const filter = options.includeArchived ? {} : { status: "active" as const };
  return CohortGroupModel.find(filter).sort({ cohortCode: 1 }).lean() as Promise<CohortView[]>;
}

/** For the authorized settings editor, including saved details of disabled channels. */
export async function getEditableCohortSettings(groupId: string | Types.ObjectId): Promise<CohortSettingsDoc> {
  await dbConnect();
  const cohort = await CohortGroupModel.findById(groupId).lean();
  if (!cohort) throw new Error(`Cohort ${String(groupId)} not found`);
  const settings = cohort.settings;
  let current = settings;
  // Upgrade only known untouched legacy email bodies.
  if (LEGACY_DEFAULT_EMAIL_BODIES.includes(settings.emailTemplateBody ?? "")) {
    const upgraded = await CohortGroupModel.findOneAndUpdate(
      { _id: cohort._id, "settings.emailTemplateBody": settings.emailTemplateBody },
      { $set: { "settings.emailTemplateBody": DEFAULT_EMAIL_BODY } },
      { returnDocument: "after" }
    ).lean();
    current = upgraded?.settings ?? { ...settings, emailTemplateBody: DEFAULT_EMAIL_BODY };
  }
  return {
    ...current,
    promptPayEnabled: current.promptPayEnabled === true,
    bankTransferEnabled: current.bankTransferEnabled === true,
  };
}

/** Supplies only enabled payment instructions to members, previews and notices. */
export async function getCohortSettings(groupId: string | Types.ObjectId): Promise<CohortSettingsDoc> {
  const settings = await getEditableCohortSettings(groupId);
  const promptPay = validatePromptPayId(settings.promptPayId ?? "");
  const recipient = normalizePromptPayRecipientName(settings.promptPayRecipientName ?? "");
  const bank = validateBankAccountSettings(settings);
  const promptPayEnabled = settings.promptPayEnabled && promptPay.valid && Boolean(promptPay.value) && recipient.valid;
  const bankTransferEnabled = settings.bankTransferEnabled && bank.valid && bank.configured;

  return {
    ...settings,
    promptPayEnabled,
    promptPayId: promptPayEnabled ? promptPay.value : "",
    promptPayRecipientName: promptPayEnabled ? recipient.value : "",
    bankTransferEnabled,
    bankName: bankTransferEnabled ? bank.value.bankName : "",
    bankAccountNumber: bankTransferEnabled ? bank.value.bankAccountNumber : "",
    bankAccountName: bankTransferEnabled ? bank.value.bankAccountName : "",
  };
}

/** Serializes settings for the editor and its save response. */
export function toCohortSettingsFormValues(settings: CohortSettingsDoc) {
  const defaultUrgentDueBehavior: "today" | "tomorrow" =
    settings.defaultUrgentDueBehavior === "tomorrow" ? "tomorrow" : "today";
  return {
    promptPayEnabled: settings.promptPayEnabled === true,
    promptPayId: settings.promptPayId ?? "",
    promptPayRecipientName: settings.promptPayRecipientName ?? "",
    bankTransferEnabled: settings.bankTransferEnabled === true,
    bankName: settings.bankName ?? "",
    bankAccountNumber: settings.bankAccountNumber ?? "",
    bankAccountName: settings.bankAccountName ?? "",
    emailTemplateSubject: settings.emailTemplateSubject ?? "",
    emailTemplateBody: settings.emailTemplateBody ?? "",
    includeAdminsInCollections: Boolean(settings.includeAdminsInCollections),
    adminSlipEmailsEnabled: Boolean(settings.adminSlipEmailsEnabled),
    sendCycleNoticesInstantly: settings.sendCycleNoticesInstantly !== false,
    defaultCycleSendTime: settings.defaultCycleSendTime ?? DEFAULT_CYCLE_SEND_TIME,
    defaultUrgentDueBehavior,
    treasuryOpeningBalanceBaht: satangToBaht(settings.treasuryOpeningBalanceSatang ?? 0),
  };
}

export async function resolveEffectiveGroupId(input: {
  studentId: string;
  cohortOverrideGroupId?: string | Types.ObjectId | null;
}): Promise<Types.ObjectId> {
  if (input.cohortOverrideGroupId) return new Types.ObjectId(String(input.cohortOverrideGroupId));
  const cohort = await getCohortByCode(deriveCohortCode(input.studentId));
  if (!cohort) throw new Error(`Unknown cohort code ${deriveCohortCode(input.studentId)}`);
  return cohort._id;
}
