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
  const yearLabel = yearLevel <= 0 ? "ยังไม่เริ่มปี 1" : yearLevel >= 5 ? "ปี 5+" : `ปี ${yearLevel}`;
  return `รุ่น ${cohort.cohortCode} · ${yearLabel}${cohort.nickname?.trim() ? ` · ${cohort.nickname.trim()}` : ""}`;
}

export function cohortNameWithoutCode(cohortCode: string, label: string): string {
  const prefix = `รุ่น ${cohortCode} · `;
  return label.startsWith(prefix) ? label.slice(prefix.length) : label;
}
