import { Types } from "mongoose";
import { dbConnect } from "@/lib/db/connect";
import {
  CohortGroupModel,
  DEFAULT_EMAIL_BODY,
  LEGACY_DEFAULT_EMAIL_BODIES,
  type CohortGroupDoc,
  type CohortSettingsDoc,
} from "@/lib/db/models";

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

/** Reads cohort preferences and upgrades only known untouched legacy email bodies. */
export async function getCohortSettings(groupId: string | Types.ObjectId): Promise<CohortSettingsDoc> {
  await dbConnect();
  const cohort = await CohortGroupModel.findById(groupId).lean();
  if (!cohort) throw new Error(`Cohort ${String(groupId)} not found`);
  const settings = cohort.settings as CohortSettingsDoc;
  if (LEGACY_DEFAULT_EMAIL_BODIES.includes(settings.emailTemplateBody ?? "")) {
    const upgraded = await CohortGroupModel.findOneAndUpdate(
      { _id: cohort._id, "settings.emailTemplateBody": settings.emailTemplateBody },
      { $set: { "settings.emailTemplateBody": DEFAULT_EMAIL_BODY } },
      { returnDocument: "after" }
    ).lean();
    return (upgraded?.settings ?? { ...settings, emailTemplateBody: DEFAULT_EMAIL_BODY }) as CohortSettingsDoc;
  }
  return settings;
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
