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
  unpaid: "ยังไม่จ่าย",
  pending_review: "รอตรวจสอบ",
  paid: "จ่ายแล้ว",
  paid_by_credit: "จ่ายด้วยเครดิต",
  rejected: "ถูกปฏิเสธ",
  overdue: "เกินกำหนด",
};

const COLLECTION_STATUS_LABELS: Record<CollectionStatus, string> = {
  draft: "ร่าง",
  active: "กำลังเก็บเงิน",
  completed: "เสร็จสิ้น",
  cancelled: "ยกเลิกแล้ว",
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
  { key: "cohortCode", label: "รุ่น", defaultSelected: false, getValue: (r) => r.cohortCode ?? "" },
  { key: "studentId", label: "รหัสนักศึกษา", defaultSelected: true, getValue: (r) => r.studentId },
  { key: "googleProfileName", label: "ชื่อบัญชี Google", defaultSelected: true, getValue: (r) => r.googleProfileName },
  { key: "studentRecordFullName", label: "ชื่อ-นามสกุล (ทะเบียน)", defaultSelected: true, getValue: (r) => r.studentRecordFullName },
  { key: "email", label: "อีเมล", defaultSelected: true, getValue: (r) => r.email },
  { key: "collectionTitle", label: "รายการเก็บเงิน", defaultSelected: true, getValue: (r) => r.collectionTitle },
  { key: "collectionStatus", label: "สถานะรายการ", defaultSelected: true, getValue: (r) => r.collectionStatus ? COLLECTION_STATUS_LABELS[r.collectionStatus] : "" },
  { key: "originalAmount", label: "ยอดตั้งต้น", defaultSelected: true, getValue: (r) => money(r.originalAmountSatang) },
  {
    key: "creditApplied",
    label: "เครดิตที่นำมาหักลบ",
    defaultSelected: true,
    getValue: (r) => money(splitBalanceApplied(r.balanceAppliedSatang).creditAppliedSatang),
  },
  {
    key: "carriedDebt",
    label: "ยอดค้างชำระยกมา",
    defaultSelected: true,
    getValue: (r) => money(splitBalanceApplied(r.balanceAppliedSatang).carriedDebtSatang),
  },
  { key: "netAmountDue", label: "ยอดที่ต้องจ่าย", defaultSelected: true, getValue: (r) => money(r.netAmountDueSatang) },
  { key: "paidAmount", label: "ยอดที่จ่ายจริง", defaultSelected: true, getValue: (r) => money(r.paidAmountSatang) },
  { key: "resultingBalance", label: "ยอดคงเหลือหลังรายการ", defaultSelected: true, getValue: (r) => money(r.resultingBalanceSatang) },
  { key: "status", label: "สถานะการจ่าย", defaultSelected: true, getValue: (r) => PAYMENT_STATUS_LABELS[r.status] },
  { key: "dueDate", label: "ครบกำหนด", defaultSelected: true, getValue: (r) => date(r.dueDate) },
  { key: "submittedAt", label: "เวลาที่ส่งสลิป", defaultSelected: true, getValue: (r) => date(r.submittedAt) },
  { key: "reviewedAt", label: "เวลาที่ตรวจสอบ", defaultSelected: true, getValue: (r) => date(r.reviewedAt) },
  { key: "reviewer", label: "ผู้ตรวจสอบ", defaultSelected: true, getValue: (r) => r.reviewerName ?? "" },
  { key: "rejectionReason", label: "เหตุผลที่ปฏิเสธ", defaultSelected: true, getValue: (r) => r.rejectionReason ?? "" },
  { key: "ocrAmount", label: "ยอดเงินที่ OCR อ่านได้", defaultSelected: false, getValue: (r) => money(r.ocrAmountSatang) },
  { key: "ocrDateTime", label: "วันเวลาที่ OCR อ่านได้", defaultSelected: false, getValue: (r) => date(r.ocrDateTime) },
  { key: "ocrReferenceId", label: "เลขที่รายการที่ OCR อ่านได้", defaultSelected: false, getValue: (r) => r.ocrReferenceId ?? "" },
  { key: "duplicateWarning", label: "สงสัยว่าเป็นสลิปซ้ำ", defaultSelected: false, getValue: (r) => (r.duplicateWarning ? "ใช่" : "ไม่ใช่") },
  { key: "memberNote", label: "หมายเหตุจากสมาชิก", defaultSelected: false, getValue: (r) => r.memberNote ?? "" },
  { key: "adminReviewNote", label: "หมายเหตุจากแอดมิน", defaultSelected: false, getValue: (r) => r.adminReviewNote ?? "" },
  { key: "notificationStatus", label: "สถานะการแจ้งเตือน", defaultSelected: false, getValue: (r) => r.notificationStatus ?? "" },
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
