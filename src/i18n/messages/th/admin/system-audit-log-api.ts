export const systemAuditLogApiMessages = {
  unsupportedParameter: "มีตัวกรองที่ระบบไม่รองรับ",
  invalidGroup: "หมวดกิจกรรมไม่ถูกต้อง",
  invalidCohort: "รุ่นไม่ถูกต้อง",
  invalidSearch: "ใช้คำค้นไม่เกิน 100 ตัวอักษร และไม่ใส่แท็บ ขึ้นบรรทัดใหม่ หรืออักขระควบคุม",
  invalidDate: "วันที่ไม่ถูกต้อง ให้เลือกวันที่ใหม่",
  reversedDates: "วันเริ่มต้องมาก่อนหรือเป็นวันเดียวกับวันสิ้นสุด",
  dateRangeLimit: "เลือกช่วงวันที่ได้ไม่เกิน 366 วัน",
  searchTimedOut: "ค้นหาไม่เสร็จทันเวลา ลองเลือกช่วงวันที่ให้สั้นลง",
  invalidPaging: "เลขหน้าและจำนวนรายการต่อหน้าต้องเป็นจำนวนเต็มตั้งแต่ 1 ขึ้นไป",
  unknownCohort: "ไม่ทราบรุ่น",
  system: "ระดับระบบ",
} as const;
