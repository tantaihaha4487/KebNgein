export const REPORT_CATEGORIES = ["payment", "account", "other"] as const;
export const REPORT_OPEN_STATUSES = ["new", "acknowledged", "in_progress"] as const;
export const REPORT_STATUSES = [...REPORT_OPEN_STATUSES, "resolved"] as const;
export const REPORT_FILTERS = ["all", "open", ...REPORT_STATUSES] as const;
export const REPORTS_PER_PAGE = 25;
export const REPORT_REPLY_LIMIT = 100;
export const REPORT_LIFETIME_LIMIT = 50;

export type ReportCategory = (typeof REPORT_CATEGORIES)[number];
export type ReportStatus = (typeof REPORT_STATUSES)[number];
export type ReportFilter = (typeof REPORT_FILTERS)[number];
export type ReportCounts = Record<(typeof REPORT_OPEN_STATUSES)[number], number> & { open: number };

export function reportReference(id: string) {
  // Keep the full object ID so the displayed reference is unique.
  return `KN-${id.toUpperCase()}`;
}

export function reportPage(raw: string | string[] | undefined) {
  return typeof raw === "string" && /^[1-9][0-9]{0,3}$/.test(raw) ? Number(raw) : 1;
}

export const memberReportsPath = "/support";
export const adminReportsPath = "/admin/system/problem-reports";
