import { TIMEZONE, TREASURY_ENTRY_TYPES, type AuditLogCategory } from "@/lib/constants";
import { FIELD_MATCH_STATUSES } from "@/lib/slip-verification/types";
import { systemAuditLogApiMessages as messages } from "@/i18n/messages/th/admin/system-audit-log-api";

export const AUDIT_LOG_GROUPS = {
  finance: { categories: ["payment", "balance", "treasury"] },
  billing: { categories: ["collection", "billing"] },
  members: { categories: ["student_record", "onboarding"] },
  admin: { categories: ["admin", "cohort", "auth"] },
  settings: { categories: ["settings"] },
  notifications: { categories: ["notification", "import_export"] },
} as const satisfies Record<string, { categories: readonly AuditLogCategory[] }>;

export type AuditLogGroupKey = keyof typeof AUDIT_LOG_GROUPS;
export type SystemLogQuery = {
  categories: AuditLogCategory[] | null;
  cohort: { kind: "all" } | { kind: "system" } | { kind: "id"; value: string } | { kind: "code"; value: string };
  search: string;
  from: Date | null;
  toExclusive: Date | null;
  page: number;
  limit: number;
};
export type ParsedSystemLogQuery = { ok: true; value: SystemLogQuery } | { ok: false; error: string };

const groupKeys = Object.keys(AUDIT_LOG_GROUPS) as AuditLogGroupKey[];
const MAX_PAGE = 1_000_000;
const MAX_RANGE_DAYS = 366;
const DAY_MS = 86_400_000;
const bangkokCalendar = new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" });

function bangkokToday(now: Date): Date {
  const parts = Object.fromEntries(bangkokCalendar.formatToParts(now).map(({ type, value }) => [type, value]));
  return localDateBoundary(`${parts.year}-${parts.month}-${parts.day}`)!;
}

function localDateBoundary(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const wallClock = Date.UTC(year, month - 1, day);
  const check = new Date(wallClock);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;

  // Convert the requested local calendar midnight into an instant, using the app timezone.
  const format = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  let instant = wallClock;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = Object.fromEntries(format.formatToParts(new Date(instant)).map((part) => [part.type, part.value]));
    const represented = Date.UTC(
      Number(parts.year), Number(parts.month) - 1, Number(parts.day),
      Number(parts.hour), Number(parts.minute), Number(parts.second),
    );
    const next = wallClock - (represented - instant);
    if (next === instant) break;
    instant = next;
  }
  return new Date(instant);
}

/** Parse a strict, bounded query. Invalid filters return 400 rather than broadening the result. */
export function parseSystemLogQuery(searchParams: URLSearchParams, now = new Date()): ParsedSystemLogQuery {
  const allowed = new Set(["groups", "cohort", "q", "from", "to", "page", "limit"]);
  for (const key of searchParams.keys()) {
    if (!allowed.has(key)) return { ok: false, error: messages.unsupportedParameter };
  }

  let categories: AuditLogCategory[] | null = null;
  const rawGroups = searchParams.get("groups");
  if (rawGroups !== null && rawGroups.trim() !== "") {
    const keys = [...new Set(rawGroups.split(",").map((part) => part.trim()).filter(Boolean))];
    if (!keys.length || keys.some((key) => !groupKeys.includes(key as AuditLogGroupKey))) {
      return { ok: false, error: messages.invalidGroup };
    }
    categories = [...new Set(keys.flatMap((key) => [...AUDIT_LOG_GROUPS[key as AuditLogGroupKey].categories]))];
  }

  const rawCohort = searchParams.get("cohort") ?? "all";
  let cohort: SystemLogQuery["cohort"];
  if (rawCohort === "all") cohort = { kind: "all" };
  else if (rawCohort === "system") cohort = { kind: "system" };
  else if (/^\d{2}$/.test(rawCohort)) cohort = { kind: "code", value: rawCohort };
  else if (/^[a-f\d]{24}$/i.test(rawCohort)) cohort = { kind: "id", value: rawCohort };
  else return { ok: false, error: messages.invalidCohort };

  const search = (searchParams.get("q") ?? "").trim();
  if (search.length > 100 || /[\u0000-\u001f\u007f]/.test(search)) {
    return { ok: false, error: messages.invalidSearch };
  }

  const rawFrom = searchParams.get("from");
  const rawTo = searchParams.get("to");
  const fromDate = rawFrom ? localDateBoundary(rawFrom) : null;
  const toStart = rawTo ? localDateBoundary(rawTo) : null;
  if ((rawFrom && !fromDate) || (rawTo && !toStart)) return { ok: false, error: messages.invalidDate };
  if (fromDate && toStart && fromDate > toStart) return { ok: false, error: messages.reversedDates };
  if (fromDate && toStart && toStart.getTime() - fromDate.getTime() > (MAX_RANGE_DAYS - 1) * DAY_MS) {
    return { ok: false, error: messages.dateRangeLimit };
  }
  let from = fromDate;
  let toExclusive = toStart ? new Date(toStart.getTime() + DAY_MS) : null;
  const windowMs = MAX_RANGE_DAYS * DAY_MS;
  // Keep all-history browsing without text/date filters. A text search always
  // carries an indexed createdAt predicate, even when the user omits dates.
  if (!from && !toExclusive && search) toExclusive = new Date(bangkokToday(now).getTime() + DAY_MS);
  if (!from && toExclusive) from = new Date(toExclusive.getTime() - windowMs);
  if (from && !toExclusive) toExclusive = new Date(from.getTime() + windowMs);

  const rawPage = searchParams.get("page") ?? "1";
  const rawLimit = searchParams.get("limit") ?? "25";
  if (!/^\d+$/.test(rawPage) || !/^\d+$/.test(rawLimit)) {
    return { ok: false, error: messages.invalidPaging };
  }
  const page = Number(rawPage);
  const requestedLimit = Number(rawLimit);
  if (!Number.isSafeInteger(page) || page < 1 || page > MAX_PAGE || !Number.isSafeInteger(requestedLimit) || requestedLimit < 1) {
    return { ok: false, error: messages.invalidPaging };
  }

  return {
    ok: true,
    value: {
      categories,
      cohort,
      search,
      from,
      toExclusive,
      page,
      limit: Math.min(requestedLimit, 100),
    },
  };
}

export function getAuditLogGroup(category: string): { key: AuditLogGroupKey } | null {
  for (const [key, group] of Object.entries(AUDIT_LOG_GROUPS)) {
    if ((group.categories as readonly string[]).includes(category)) return { key: key as AuditLogGroupKey };
  }
  return null;
}

const MAX_METADATA_DEPTH = 6;
const MAX_METADATA_ARRAY = 100;
const MAX_METADATA_STRING = 2_000;

// Mixed metadata predates this screen. Project only reviewed, structured evidence; a
// denylist alone would expose an unknown legacy field merely because it lacks a secret-like name.
const METADATA_STRING_KEYS = new Set([
  "status", "previousStatus", "nextStatus", "stage", "source", "provider", "errorCode",
  "reportCategory", "cohortCode", "nickname", "name", "title", "oldAcademicYear", "newAcademicYear",
  "paymentDestinationSource", "slipTransactionSource", "slipTransactionReason", "type",
  "archivedAt",
]);
const METADATA_NUMBER_KEYS = new Set([
  "amountSatang", "amountDeltaSatang", "balanceAfterSatang", "fromSatang", "toSatang",
  "cachedSatang", "ledgerTotalSatang", "deltaSatang", "creditAppliedSatang", "netAmountDueSatang",
  "totalPayments", "outstandingPayments", "affectedPaymentCount", "reversalEligiblePaymentCount",
  "cashPaidPaymentCount", "creditReturnedSatang", "debtRestoredSatang", "collectionsChecked",
  "paymentsCreated", "paidByCredit", "skippedForLock", "submittedPaidAmountSatang", "errorCount",
  "count", "rowCount", "queuedCount", "skippedCount", "skippedExisting", "skippedNotEnrolled",
  "remainingActiveSuperAdmins", "settingsRevision", "intervalDays", "statusCode",
]);
const METADATA_COUNT_KEYS = new Set([
  "cyclesEvaluated", "collectionsCreated", "skipped", "errors", "memberCount", "paidByCreditCount",
]);
const DETAIL_ENUMS = new Map<string, ReadonlySet<string>>([
  ["amountMatch", new Set(FIELD_MATCH_STATUSES)],
  ["receiverMatch", new Set(FIELD_MATCH_STATUSES)],
  ["entryType", new Set(TREASURY_ENTRY_TYPES)],
]);
const METADATA_BOOLEAN_KEYS = new Set([
  "enabled", "fullyCovered", "duplicateWarning", "confirmedDistinctReference", "hasScreenshot",
  "sentReply", "groupAdmin", "apiKeyUpdated", "apiKeyCleared", "previousEnabled", "nextEnabled", "ok",
  "viaAdminLink", "selfServiceOnboarding",
]);
const METADATA_STRING_ARRAY_KEYS = new Set(["changedFields", "fields", "cohortCodes"]);
const METADATA_OBJECT_KEYS = new Set(["before", "after", "previous", "next"]);
const PAYMENT_STATUSES = new Set(["pending_review", "paid", "paid_by_credit", "overdue", "unpaid", "rejected"]);
const REPORT_STATUSES = new Set(["new", "acknowledged", "in_progress", "resolved"]);
const REPORT_CATEGORIES = new Set(["payment", "account", "other"]);
const CSV_IMPORT_STAGES = new Set(["read_file", "validate_csv", "validate_cohort", "duplicate_student", "write_records"]);

export function sanitizeAuditMetadata(value: unknown, depth = 0): unknown {
  // Audit metadata is Mixed, including historical rows. Never pass a top-level primitive,
  // array, BSON wrapper, or other arbitrary value through as displayable content.
  if (depth === 0 && (!value || typeof value !== "object" || Array.isArray(value)
    || value instanceof Date || value instanceof Uint8Array || value instanceof ArrayBuffer
    || value instanceof Map || value instanceof Set)) return {};
  if (value === null || typeof value === "boolean" || typeof value === "number") {
    return typeof value !== "number" || Number.isSafeInteger(value) ? value : undefined;
  }
  if (typeof value === "string") return value.length > MAX_METADATA_STRING ? `${value.slice(0, MAX_METADATA_STRING)}…` : value;
  if (depth >= MAX_METADATA_DEPTH) return undefined;
  if (Array.isArray(value)) return value.slice(0, MAX_METADATA_ARRAY).map((entry) => sanitizeAuditMetadata(entry, depth + 1)).filter((entry) => entry !== undefined);
  if (typeof value !== "object") return null;

  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (value instanceof Uint8Array || value instanceof ArrayBuffer || value instanceof Map || value instanceof Set) return undefined;

  const record = value as Record<string, unknown>;
  const result: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(record)) {
    let clean: unknown;
    if (METADATA_STRING_KEYS.has(key) && typeof entry === "string") {
      if (/[\u0000-\u001f\u007f]/.test(entry)) continue;
      if (key === "stage" && !CSV_IMPORT_STAGES.has(entry)) continue;
      if ((key === "status" || key === "previousStatus" || key === "nextStatus") && !REPORT_STATUSES.has(entry) && !PAYMENT_STATUSES.has(entry)) continue;
      if (key === "reportCategory" && !REPORT_CATEGORIES.has(entry)) continue;
      clean = entry.length > MAX_METADATA_STRING ? `${entry.slice(0, MAX_METADATA_STRING)}.` : entry;
    } else if (DETAIL_ENUMS.has(key) && typeof entry === "string" && DETAIL_ENUMS.get(key)?.has(entry)) {
      clean = entry;
    } else if (METADATA_COUNT_KEYS.has(key) && typeof entry === "number" && Number.isSafeInteger(entry) && entry >= 0) {
      clean = entry;
    } else if (METADATA_NUMBER_KEYS.has(key) && typeof entry === "number" && Number.isSafeInteger(entry)) {
      clean = entry;
    } else if (METADATA_BOOLEAN_KEYS.has(key) && typeof entry === "boolean") {
      clean = entry;
    } else if (METADATA_STRING_ARRAY_KEYS.has(key) && Array.isArray(entry)) {
      clean = entry.slice(0, MAX_METADATA_ARRAY).filter((item): item is string => typeof item === "string" && !/[\u0000-\u001f\u007f]/.test(item)).map((item) => item.slice(0, 100));
    } else if (key === "countsByStatus" && entry && typeof entry === "object" && !Array.isArray(entry)) {
      clean = Object.fromEntries(Object.entries(entry as Record<string, unknown>)
        .filter(([status, count]) => PAYMENT_STATUSES.has(status) && typeof count === "number" && Number.isSafeInteger(count) && count >= 0));
    } else if (METADATA_OBJECT_KEYS.has(key) && entry && typeof entry === "object" && !Array.isArray(entry)) {
      clean = sanitizeAuditMetadata(entry, depth + 1);
    } else {
      continue;
    }
    if (clean !== undefined && clean !== null &&
      !(Array.isArray(clean) && clean.length === 0) &&
      !(typeof clean === "object" && Object.keys(clean).length === 0)) result[key] = clean;
  }
  return result;
}

export function escapeRegexLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
