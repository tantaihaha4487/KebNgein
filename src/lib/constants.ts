import { constantsMessages as messages } from "@/i18n/messages/th/common/lib";
import { productMessages } from "@/i18n/messages/th/common/product";

export const APP_NAME = productMessages.shortName;
export const APP_NAME_TH = productMessages.thaiName;
export const TIMEZONE = "Asia/Bangkok";
export const UBU_EMAIL_DOMAIN = "ubu.ac.th";

export const STUDENT_ID_LENGTH = 11;

export const SLIP_MAX_SIZE_MB = 4;
export const SLIP_MAX_SIZE_BYTES = SLIP_MAX_SIZE_MB * 1024 * 1024;
export const SLIP_ACCEPTED_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;
export const RECEIPT_MAX_SIZE_BYTES = SLIP_MAX_SIZE_BYTES;
export const RECEIPT_ACCEPTED_MIME_TYPES = SLIP_ACCEPTED_MIME_TYPES;

export const NOTIFICATION_MAX_ATTEMPTS = 3;
export const NOTIFICATION_LEASE_MS = 2 * 60 * 1000;

export const DEFAULT_DUE_IN_DAYS = 3;
export const DEFAULT_CYCLE_SEND_TIME = "08:00";

export const USER_ROLES = ["member", "admin"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const COHORT_STATUSES = ["active", "archived"] as const;
export type CohortStatus = (typeof COHORT_STATUSES)[number];

export const SUPER_ADMIN_SOURCES = ["env", "ui"] as const;
export type SuperAdminSource = (typeof SUPER_ADMIN_SOURCES)[number];

export const USER_STATUSES = [
  "onboarding",
  "pending",
  "active",
  "rejected",
  "disabled",
] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const STUDENT_RECORD_STATUSES = ["available", "linked", "disabled"] as const;
export type StudentRecordStatus = (typeof STUDENT_RECORD_STATUSES)[number];

export const COLLECTION_TYPES = ["recurring", "urgent"] as const;
export type CollectionType = (typeof COLLECTION_TYPES)[number];

export const COLLECTION_STATUSES = ["draft", "active", "completed", "cancelled"] as const;
export type CollectionStatus = (typeof COLLECTION_STATUSES)[number];

export const PAYMENT_STATUSES = [
  "unpaid",
  "pending_review",
  "paid",
  "paid_by_credit",
  "rejected",
  "overdue",
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const TREASURY_ENTRY_TYPES = ["income", "expense"] as const;
export type TreasuryEntryType = (typeof TREASURY_ENTRY_TYPES)[number];

export const TREASURY_ENTRY_STATUSES = ["active", "voided"] as const;
export type TreasuryEntryStatus = (typeof TREASURY_ENTRY_STATUSES)[number];

export const BALANCE_SOURCE_TYPES = [
  "overpayment",
  "underpayment",
  "credit_applied",
  "collection_cancelled",
  "admin_adjustment",
] as const;
export type BalanceSourceType = (typeof BALANCE_SOURCE_TYPES)[number];

export const NOTIFICATION_JOB_TYPES = [
  "collection_notice",
  "payment_rejected",
  "admin_slip_submitted",
  "credit_available",
  "manual_resend",
] as const;
export type NotificationJobType = (typeof NOTIFICATION_JOB_TYPES)[number];

export const NOTIFICATION_JOB_STATUSES = [
  "queued",
  "processing",
  "sent",
  "failed",
  "cancelled",
] as const;
export type NotificationJobStatus = (typeof NOTIFICATION_JOB_STATUSES)[number];

export const AUDIT_LOG_CATEGORIES = [
  "auth",
  "admin",
  "student_record",
  "onboarding",
  "billing",
  "collection",
  "payment",
  "balance",
  "notification",
  "settings",
  "import_export",
  "treasury",
  "cohort",
] as const;
export type AuditLogCategory = (typeof AUDIT_LOG_CATEGORIES)[number];

export const PDPA_CONSENT_VERSION = "1.1";
export const DEFAULT_PRIVACY_CONTACT_EMAIL = "support@otamunic.app";

export const PDPA_CONSENT_TEXT_TH = messages.pDPACONSENTTEXTTH;

export const SAFE_ERROR_MESSAGES_TH = {
  invalidDomain: messages.invalidDomain,
  pendingApproval: messages.pendingApproval,
  invalidStudentId: messages.invalidStudentId,
  ocrFailed: messages.ocrFailed,
} as const;
