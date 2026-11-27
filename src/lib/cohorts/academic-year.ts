import { cohortsAcademicYearMessages as messages } from "@/i18n/messages/th/common/cohorts";
import { formatMessage } from "@/i18n/format-message";

import { Types } from "mongoose";
import { dbConnect } from "@/lib/db/connect";
import { AppSettingsModel, APP_SETTINGS_ID, CohortGroupModel } from "@/lib/db/models";
import { writeAuditLog } from "@/lib/audit/log";
import { formatCohortLabel } from "@/lib/cohorts";
import { CohortServiceError } from "@/lib/cohorts/service-error";
import type { ServiceActor } from "@/lib/cohorts/service-types";
import { getSettings } from "@/lib/settings/get-settings";

export const ACADEMIC_YEAR_MIN = 2500;
export const ACADEMIC_YEAR_MAX = 2700;

function validateAcademicYear(year: number): void {
  if (!Number.isInteger(year) || year < ACADEMIC_YEAR_MIN || year > ACADEMIC_YEAR_MAX) {
    throw new CohortServiceError(formatMessage(messages.error, { ACADEMIC_YEAR_MIN: `${ACADEMIC_YEAR_MIN}`, ACADEMIC_YEAR_MAX: `${ACADEMIC_YEAR_MAX}` }));
  }
}

export type AcademicYearPreview = {
  groupId: string;
  cohortCode: string;
  labelBefore: string;
  labelAfter: string;
};

export async function previewAcademicYearChange(newYear: number): Promise<AcademicYearPreview[]> {
  validateAcademicYear(newYear);
  await dbConnect();
  const [settings, cohorts] = await Promise.all([
    getSettings(),
    CohortGroupModel.find({ status: "active" }).sort({ cohortCode: 1 }).lean(),
  ]);
  return cohorts.map((cohort) => ({
    groupId: String(cohort._id),
    cohortCode: cohort.cohortCode,
    labelBefore: formatCohortLabel(cohort, settings.currentAcademicYear),
    labelAfter: formatCohortLabel(cohort, newYear),
  }));
}

export async function setAcademicYear(newYear: number, actor: ServiceActor) {
  validateAcademicYear(newYear);
  await dbConnect();
  const settings = await getSettings();
  const oldYear = settings.currentAcademicYear;
  if (oldYear === newYear) return settings;

  const updated = await AppSettingsModel.findOneAndUpdate(
    { _id: APP_SETTINGS_ID, currentAcademicYear: oldYear },
    { $set: { currentAcademicYear: newYear, updatedBy: new Types.ObjectId(actor.id) } },
    { returnDocument: "after" }
  ).lean();
  if (!updated) throw new CohortServiceError(messages.error2, 409);

  await writeAuditLog({
    actorUserId: actor.id,
    actorEmail: actor.email,
    groupId: null,
    category: "cohort",
    action: "academic_year_changed",
    entityType: "app_settings",
    entityId: APP_SETTINGS_ID,
    metadata: { oldAcademicYear: oldYear, newAcademicYear: newYear },
  });
  return updated;
}
