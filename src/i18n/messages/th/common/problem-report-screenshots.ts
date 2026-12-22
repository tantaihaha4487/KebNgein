import { REPORT_SCREENSHOT_MAX_MB } from "@/lib/problem-reports/screenshot-contract";

export const problemReportScreenshotMessages = {
  field: "ภาพหน้าจอ (ถ้ามี)",
  attachment: "ภาพหน้าจอที่แนบ",
  preview: "ตัวอย่างภาพหน้าจอ",
  open: "เปิดภาพหน้าจอ",
  remove: "นำภาพออก",
  dismiss: "ส่งโดยไม่แนบภาพ",
  hint: `แนบได้ 1 ภาพ ไฟล์ PNG, JPEG หรือ WebP ไม่เกิน ${REPORT_SCREENSHOT_MAX_MB} MB`,
  privacy: "ก่อนส่ง โปรดปิดข้อมูลส่วนตัวและข้อมูลการเงินที่ไม่จำเป็น เช่น เลขบัญชี สลิป หรือรหัสผ่าน",
  tooLarge: `ภาพต้องมีขนาดไม่เกิน ${REPORT_SCREENSHOT_MAX_MB} MB`,
  encodedTooLarge: "แปลงภาพแล้วแต่ไฟล์ยังใหญ่เกินกำหนด ลองย่อหรือตัดภาพแล้วแนบใหม่ หรือนำภาพออกแล้วส่งเรื่องได้เลย",
  invalid: "ใช้ภาพนี้ไม่ได้ ลองย่อภาพหรือเลือกไฟล์ PNG, JPEG หรือ WebP ใหม่",
} as const;
