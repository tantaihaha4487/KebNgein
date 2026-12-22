export const systemAuditLogApiMessages = {
  unsupportedParameter: "พารามิเตอร์ไม่รองรับ",
  invalidGroup: "กลุ่มบันทึกไม่ถูกต้อง",
  invalidCohort: "รุ่นไม่ถูกต้อง",
  invalidSearch: "คำค้นหายาวเกินไปหรือมีอักขระควบคุม",
  invalidDate: "รูปแบบวันที่ไม่ถูกต้อง",
  reversedDates: "วันที่เริ่มต้องไม่อยู่หลังวันที่สิ้นสุด",
  dateRangeLimit: "ช่วงวันที่ค้นหาได้ไม่เกิน 366 วัน",
  searchTimedOut: "ค้นหาใช้เวลานานเกินไป ลองระบุช่วงวันที่ให้แคบลง",
  invalidPaging: "หมายเลขหน้าและจำนวนรายการต้องเป็นจำนวนเต็มบวก",
  unknownCohort: "ไม่ทราบรุ่น",
  system: "ระบบ",
} as const;
