import { TIMEZONE, TREASURY_ENTRY_TYPES, NOTIFICATION_JOB_TYPES, PAYMENT_STATUSES, SUPER_ADMIN_SOURCES, type AuditLogCategory } from "@/lib/constants";
import { EXPORT_FIELD_DEFINITIONS } from "@/lib/csv/export-payments";
import { REPORT_CATEGORIES, REPORT_STATUSES } from "@/lib/problem-reports/contract";
import { PAYMENT_DESTINATION_SOURCES } from "@/lib/payment-destination/types";
import { EXTERNAL_SLIP_PROVIDERS, EXTERNAL_VERIFICATION_STATUSES, FIELD_MATCH_STATUSES } from "@/lib/slip-verification/types";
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
// Mixed legacy rows can carry user text even under familiar keys. Never return a
// string merely because its property name is recognized: validate the value too.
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
const METADATA_OBJECT_KEYS = new Set(["before", "after", "previous", "next"]);
const PAYMENT_STATUS_SET: ReadonlySet<string> = new Set(PAYMENT_STATUSES);
const AUDIT_STATUSES = new Set([...PAYMENT_STATUSES, ...EXTERNAL_VERIFICATION_STATUSES, ...REPORT_STATUSES]);
export const METADATA_ENUMS: ReadonlyMap<string, ReadonlySet<string>> = new Map<string, ReadonlySet<string>>([
  ...DETAIL_ENUMS,
  ["status", AUDIT_STATUSES], ["previousStatus", AUDIT_STATUSES], ["nextStatus", AUDIT_STATUSES],
  ["stage", new Set(["read_file", "validate_csv", "validate_cohort", "duplicate_student", "write_records"])],
  ["reportCategory", new Set(REPORT_CATEGORIES)],
  ["provider", new Set(EXTERNAL_SLIP_PROVIDERS)], ["paymentDestinationSource", new Set(PAYMENT_DESTINATION_SOURCES)],
  ["type", new Set(NOTIFICATION_JOB_TYPES)], ["source", new Set(SUPER_ADMIN_SOURCES)],
  ["slipTransactionSource", new Set(["qr", "admin", "without_reference"])],
]);
const EXPORT_FIELD_NAMES: ReadonlySet<string> = new Set(EXPORT_FIELD_DEFINITIONS.map(({ key }) => key));
export const FIELD_NAMES: ReadonlySet<string> = new Set([
  "name", "title", "description", "nickname", "fullName", "rosterEmail", "studentId", "amountSatang",
  "collectionTitleTemplate", "intervalDays", "dueInDays", "paymentDestinationSource", "promptPayId", "promptPayEnabled",
  "promptPayRecipientName", "bankTransferEnabled", "bankName", "bankAccountNumber", "bankAccountName",
  "provider", "slipOkBranchId", "customEndpointUrl", "customAuthHeaderName", "timeoutMs", "apiKey", "apiKeyCleared",
  "appDisplayName", "supportContact", "emailSendingEnabled", "studentReviewEmailsEnabled", "ocrEnabled",
  "automaticCyclesEnabled", "billRetroactivelyOnMemberLink",
]);

export function sanitizeAuditMetadata(value: unknown, depth = 0): Record<string, unknown> {
  if (depth >= MAX_METADATA_DEPTH || !value || typeof value !== "object" ||
    (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) return {};
  const result: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    let clean: unknown;
    if (typeof entry === "string" && METADATA_ENUMS.get(key)?.has(entry)) {
      clean = entry;
    } else if (key === "cohortCode" && typeof entry === "string" && /^\d{2}$/.test(entry)) {
      clean = entry;
    } else if (key === "archivedAt" && typeof entry === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(entry) && Number.isFinite(Date.parse(entry))) {
      clean = entry;
    } else if ((key === "oldAcademicYear" || key === "newAcademicYear") && typeof entry === "number" && Number.isInteger(entry) && entry >= 2400 && entry <= 3000) {
      clean = entry;
    } else if (METADATA_COUNT_KEYS.has(key) && typeof entry === "number" && Number.isSafeInteger(entry) && entry >= 0) {
      clean = entry;
    } else if (METADATA_NUMBER_KEYS.has(key) && typeof entry === "number" && Number.isSafeInteger(entry)) {
      clean = entry;
    } else if (METADATA_BOOLEAN_KEYS.has(key) && typeof entry === "boolean") {
      clean = entry;
    } else if ((key === "changedFields" || key === "fields" || key === "cohortCodes") && Array.isArray(entry)) {
      clean = entry.slice(0, MAX_METADATA_ARRAY).filter((item) => typeof item === "string"
        && (key === "cohortCodes" ? /^\d{2}$/.test(item) : key === "fields" ? EXPORT_FIELD_NAMES.has(item) : FIELD_NAMES.has(item)));
    } else if (key === "countsByStatus" && entry && typeof entry === "object" && !Array.isArray(entry)) {
      clean = Object.fromEntries(Object.entries(entry).filter(([status, count]) =>
        PAYMENT_STATUS_SET.has(status) && typeof count === "number" && Number.isSafeInteger(count) && count >= 0));
    } else if (METADATA_OBJECT_KEYS.has(key)) {
      clean = sanitizeAuditMetadata(entry, depth + 1);
    }
    if (clean !== undefined && clean !== null && (typeof clean !== "object" || Object.keys(clean).length)) result[key] = clean;
  }
  return result;
}

export function escapeRegexLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
