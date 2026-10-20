export const APP_NAME = "KebNgein";
export const APP_NAME_TH = "เก็บเงิน";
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

export const PDPA_CONSENT_VERSION = "1.0";

export const PDPA_CONSENT_TEXT_TH = `ระบบ KebNgein จำเป็นต้องเก็บข้อมูลบัญชี Google, อีเมล, ชื่อ, รหัสนักศึกษา, ข้อมูลรายการเก็บเงิน, สถานะการชำระเงิน และหลักฐานสลิป เพื่อใช้สำหรับจัดการการเก็บเงินภายในกลุ่มนักศึกษาเท่านั้น

ข้อมูลนี้จะถูกใช้โดยผู้ดูแลระบบเพื่อยืนยันตัวตน ติดตามสถานะการชำระเงิน ตรวจสอบหลักฐาน และจัดทำรายงานที่เกี่ยวข้อง

การกดยินยอมหมายถึงคุณรับทราบและยินยอมให้ระบบจัดเก็บและใช้ข้อมูลดังกล่าวตามวัตถุประสงค์นี้`;

export const SAFE_ERROR_MESSAGES_TH = {
  invalidDomain: "กรุณาเข้าสู่ระบบด้วยบัญชี UBU (@ubu.ac.th)",
  pendingApproval: "บัญชีของคุณกำลังรอแอดมินตรวจสอบ",
  invalidStudentId: "รหัสนักศึกษาต้องเป็นตัวเลข 11 หลัก",
  ocrFailed: "อ่านข้อมูลจากสลิปไม่สำเร็จ แต่ยังส่งสลิปได้ กรุณากรอกยอดที่จ่ายเอง",
} as const;
