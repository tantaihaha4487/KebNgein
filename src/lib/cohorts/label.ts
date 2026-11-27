import { cohortsLabelMessages as messages } from "@/i18n/messages/th/common/cohorts";
import { formatMessage } from "@/i18n/format-message";

// Pure cohort helpers with no database imports, so client components can use them.

export function deriveCohortCode(studentId: string): string {
  return studentId.slice(0, 2);
}

export function computeYearLevel(cohortCode: string, currentAcademicYear: number): number {
  return currentAcademicYear - (2500 + Number(cohortCode)) + 1;
}

export function formatCohortLabel(
  cohort: { cohortCode: string; nickname?: string | null },
  currentAcademicYear: number
): string {
  const yearLevel = computeYearLevel(cohort.cohortCode, currentAcademicYear);
  const yearLabel = yearLevel <= 0 ? messages.yearLabel : yearLevel >= 5 ? messages.yearLabel2 : formatMessage(messages.yearLabel3, { yearLevel: `${yearLevel}` });
  return formatMessage(messages.cohortLabel, { cohortCode: `${cohort.cohortCode}`, yearLabel: `${yearLabel}`, value3: `${cohort.nickname?.trim() ? ` · ${cohort.nickname.trim()}` : ""}` });
}

export function cohortNameWithoutCode(cohortCode: string, label: string): string {
  const prefix = formatMessage(messages.prefix, { cohortCode: `${cohortCode}` });
  return label.startsWith(prefix) ? label.slice(prefix.length) : label;
}
