import { csvExportPaymentsMessages as messages } from "@/i18n/messages/th/common/csv";

import { splitBalanceApplied } from "@/lib/billing/balance-breakdown";
import { formatBaht } from "@/lib/validation/amount";
import { formatDateTime } from "@/lib/format-date";
import type { CollectionStatus, PaymentStatus } from "@/lib/constants";

export type PaymentExportRow = {
  cohortCode?: string;
  studentId: string;
  googleProfileName: string;
  studentRecordFullName: string;
  email: string;
  collectionTitle: string;
  collectionStatus?: CollectionStatus;
  originalAmountSatang: number;
  balanceAppliedSatang: number;
  netAmountDueSatang: number;
  paidAmountSatang: number;
  resultingBalanceSatang: number | null;
  status: PaymentStatus;
  dueDate: Date;
  submittedAt: Date | null;
  reviewedAt: Date | null;
  reviewerName: string | null;
  rejectionReason: string | null;
  ocrAmountSatang: number | null;
  ocrDateTime: Date | null;
  ocrReferenceId: string | null;
  duplicateWarning: boolean;
  memberNote: string | null;
  adminReviewNote: string | null;
  notificationStatus: string | null;
};

const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  unpaid: messages.unpaid,
  pending_review: messages.pendingReview,
  paid: messages.paid,
  paid_by_credit: messages.paidByCredit,
  rejected: messages.rejected,
  overdue: messages.overdue,
};

const COLLECTION_STATUS_LABELS: Record<CollectionStatus, string> = {
  draft: messages.draft,
  active: messages.active,
  completed: messages.completed,
  cancelled: messages.cancelled,
};

function money(satang: number | null): string {
  return satang == null ? "" : formatBaht(satang);
}

function date(value: Date | null): string {
  return value == null ? "" : formatDateTime(value);
}

export type ExportFieldDefinition = {
  key: string;
  label: string;
  defaultSelected: boolean;
  getValue: (row: PaymentExportRow) => string;
};

/** Requirement §25: default-selected fields first, then optional fields — this array's order is the CSV column order. */
export const EXPORT_FIELD_DEFINITIONS: ExportFieldDefinition[] = [
  { key: "cohortCode", label: messages.cohort, defaultSelected: false, getValue: (r) => r.cohortCode ?? "" },
  { key: "studentId", label: messages.studentId, defaultSelected: true, getValue: (r) => r.studentId },
  { key: "googleProfileName", label: messages.label, defaultSelected: true, getValue: (r) => r.googleProfileName },
  { key: "studentRecordFullName", label: messages.label2, defaultSelected: true, getValue: (r) => r.studentRecordFullName },
  { key: "email", label: messages.email, defaultSelected: true, getValue: (r) => r.email },
  { key: "collectionTitle", label: messages.collection, defaultSelected: true, getValue: (r) => r.collectionTitle },
  { key: "collectionStatus", label: messages.label3, defaultSelected: true, getValue: (r) => r.collectionStatus ? COLLECTION_STATUS_LABELS[r.collectionStatus] : "" },
  { key: "originalAmount", label: messages.label4, defaultSelected: true, getValue: (r) => money(r.originalAmountSatang) },
  {
    key: "creditApplied",
    label: messages.label5,
    defaultSelected: true,
    getValue: (r) => money(splitBalanceApplied(r.balanceAppliedSatang).creditAppliedSatang),
  },
  {
    key: "carriedDebt",
    label: messages.label6,
    defaultSelected: true,
    getValue: (r) => money(splitBalanceApplied(r.balanceAppliedSatang).carriedDebtSatang),
  },
  { key: "netAmountDue", label: messages.label7, defaultSelected: true, getValue: (r) => money(r.netAmountDueSatang) },
  { key: "paidAmount", label: messages.label8, defaultSelected: true, getValue: (r) => money(r.paidAmountSatang) },
  { key: "resultingBalance", label: messages.label9, defaultSelected: true, getValue: (r) => money(r.resultingBalanceSatang) },
  { key: "status", label: messages.label10, defaultSelected: true, getValue: (r) => PAYMENT_STATUS_LABELS[r.status] },
  { key: "dueDate", label: messages.label11, defaultSelected: true, getValue: (r) => date(r.dueDate) },
  { key: "submittedAt", label: messages.label12, defaultSelected: true, getValue: (r) => date(r.submittedAt) },
  { key: "reviewedAt", label: messages.label13, defaultSelected: true, getValue: (r) => date(r.reviewedAt) },
  { key: "reviewer", label: messages.label14, defaultSelected: true, getValue: (r) => r.reviewerName ?? "" },
  { key: "rejectionReason", label: messages.label15, defaultSelected: true, getValue: (r) => r.rejectionReason ?? "" },
  { key: "ocrAmount", label: messages.label16, defaultSelected: false, getValue: (r) => money(r.ocrAmountSatang) },
  { key: "ocrDateTime", label: messages.label17, defaultSelected: false, getValue: (r) => date(r.ocrDateTime) },
  { key: "ocrReferenceId", label: messages.label18, defaultSelected: false, getValue: (r) => r.ocrReferenceId ?? "" },
  { key: "duplicateWarning", label: messages.label19, defaultSelected: false, getValue: (r) => (r.duplicateWarning ? messages.yes : messages.no) },
  { key: "memberNote", label: messages.label20, defaultSelected: false, getValue: (r) => r.memberNote ?? "" },
  { key: "adminReviewNote", label: messages.label21, defaultSelected: false, getValue: (r) => r.adminReviewNote ?? "" },
  { key: "notificationStatus", label: messages.label22, defaultSelected: false, getValue: (r) => r.notificationStatus ?? "" },
];

export const DEFAULT_EXPORT_FIELD_KEYS = EXPORT_FIELD_DEFINITIONS.filter((f) => f.defaultSelected).map((f) => f.key);

/** RFC4180 field escaping: quote and double-up embedded quotes whenever the value needs it. */
function escapeCsvField(value: string, isText = true): string {
  // Quoting is CSV syntax, not spreadsheet formula neutralization. Preserve
  // numeric money columns while forcing lower-trust text to remain literal.
  const literal = isText && /^[\s\uFEFF]*[=+\-@]/u.test(value) ? `'${value}` : value;
  if (/[",\n\r]/.test(literal)) {
    return `"${literal.replace(/"/g, '""')}"`;
  }
  return literal;
}

/**
 * Requirement §25: builds CSV text (header + rows) for the admin-selected field checklist,
 * in the fixed column order defined by EXPORT_FIELD_DEFINITIONS regardless of selection order.
 * Unknown keys are silently ignored so a stale/tampered `fields` query param can't error out.
 */
export function buildPaymentsCsv(rows: PaymentExportRow[], selectedKeys: string[]): string {
  const selected = new Set(selectedKeys);
  const fields = EXPORT_FIELD_DEFINITIONS.filter((f) => selected.has(f.key));

  const moneyKeys = new Set(["originalAmount", "creditApplied", "carriedDebt", "netAmountDue", "paidAmount", "resultingBalance", "ocrAmount"]);
  const lines = [fields.map((f) => escapeCsvField(f.label)).join(",")];
  for (const row of rows) {
    lines.push(fields.map((f) => escapeCsvField(f.getValue(row), !moneyKeys.has(f.key))).join(","));
  }
  return lines.join("\r\n");
}

/**
 * Builds a `Content-Disposition` header value for the payments export CSV.
 * The plain `filename` parameter must be ByteString-representable (Fetch/Headers
 * requirement), so it strips non-ASCII characters (e.g. Thai collection titles)
 * rather than keeping them — the RFC 5987 `filename*=UTF-8''...` parameter carries
 * the real title for clients that support it, which all modern browsers do.
 */
export function buildCsvContentDisposition(collectionTitle: string): string {
  const asciiTitle = collectionTitle.replace(/[^a-zA-Z0-9_-]+/g, "_") || "export";
  const utf8Filename = encodeURIComponent(`${collectionTitle}_payments.csv`);
  return `attachment; filename="${asciiTitle}_payments.csv"; filename*=UTF-8''${utf8Filename}`;
}
