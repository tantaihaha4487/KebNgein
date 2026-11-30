import { adminReportsPath, reportPage, type ReportFilter } from "./contract";
import { reportFilterSchema } from "./input";

type SearchValue = string | string[] | undefined;
export type SystemReportSearchParams = Partial<Record<"status" | "cohort" | "reference" | "page", SearchValue>>;

export type SystemReportFilters = {
  status: ReportFilter;
  cohort: string;
  reference: string;
};

export const REPORT_REFERENCE_SEARCH_MAX_LENGTH = 64;

function boundedSearchValue(value: SearchValue, maxLength: number) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

export function parseSystemReportQuery(query: SystemReportSearchParams) {
  return {
    filters: {
      status: reportFilterSchema.safeParse(query.status).data ?? "all",
      // CohortCode is always two digits; a third character keeps invalid inputs from matching.
      cohort: boundedSearchValue(query.cohort, 3),
      reference: boundedSearchValue(query.reference, REPORT_REFERENCE_SEARCH_MAX_LENGTH),
    } satisfies SystemReportFilters,
    page: reportPage(query.page),
  };
}

/** Resolve a pasted full reference or ObjectId; partial searches never scan report data. */
export function reportIdFromReference(value: string) {
  return /^(?:KN-)?([0-9a-f]{24})$/i.exec(value.trim())?.[1].toLowerCase() ?? null;
}

export function systemReportQueueHref(filters: SystemReportFilters, page = 1) {
  const params = new URLSearchParams({ status: filters.status });
  if (filters.cohort) params.set("cohort", filters.cohort);
  if (filters.reference) params.set("reference", filters.reference);
  if (page > 1) params.set("page", String(page));
  return `${adminReportsPath}?${params}`;
}
