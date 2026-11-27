export const validationAmountMessages = {
  bahtWithUnit: "{{value}}฿{{value2}}",
} as const;

export const validationCsvImportMessages = {
  message: "ไฟล์ CSV ต้องมีขนาดไม่เกิน 2 MB",
  importMessage: "นำเข้า CSV ได้ไม่เกิน 10,000 รายการต่อครั้ง",
  message2: "ไฟล์ CSV ว่างเปล่า",
  notFoundMessage: "ไม่พบคอลัมน์ที่จำเป็น: {{missingColumns}}",
  message3: "ไม่รู้จักคอลัมน์: {{unknownColumns}}",
  message4: "จำนวนคอลัมน์ไม่ตรงกับหัวตาราง (พบ {{length}} คอลัมน์)",
  message5: "รหัสนักศึกษาไม่ถูกต้อง: \"{{value}}\"",
  requiredMessage: "ต้องระบุชื่อ-นามสกุล",
  message6: "รหัสนักศึกษาซ้ำกับแถวที่ {{firstSeenRow}}: {{studentId}}",
  notFoundMessage2: "ไม่พบรุ่น {{cohortCode}} สำหรับรหัสนักศึกษา {{studentId}}",
} as const;

export const validationPromptpayIdMessages = {
  error: "PromptPay ID ต้องเป็นเบอร์โทร 10 หลัก (ขึ้นต้นด้วย 0) หรือเลขบัตรประชาชน 13 หลัก",
} as const;

export const validationPromptpayRecipientNameMessages = {
  error: "ชื่อผู้รับเงินต้องเป็นข้อความ",
  error2: "ชื่อผู้รับเงินต้องไม่เกิน {{PROMPTPAY_RECIPIENT_NAME_MAX_LENGTH}} ตัวอักษร",
} as const;

export const validationRegRosterMessages = {
  message: "ไฟล์ต้องมีขนาดไม่เกิน 5 MB",
  message2: "ไม่ใช่ไฟล์รายชื่อจาก REG — ใช้ไฟล์ .doc ที่กดไอคอน Word ในหน้ารายชื่อนักศึกษา",
  notFoundMessage: "ไม่พบตารางรายชื่อ (รหัสประจำตัว, ชื่อ, สถานภาพ) ในไฟล์",
  importMessage: "นำเข้าได้ไม่เกิน 10,000 รายการต่อครั้ง",
  message3: "รหัสนักศึกษาไม่ถูกต้อง: \"{{value}}\"",
  emptyMessage: "ไม่มีชื่อของรหัส {{studentId}}",
  message4: "รหัสนักศึกษาซ้ำกับแถวที่ {{firstSeen}}: {{studentId}}",
  notFoundMessage2: "ไม่พบรายชื่อนักศึกษาในไฟล์",
} as const;

export const validationSlipUploadMessages = {
  error: "ไฟล์ว่างเปล่า",
  error2: "ไฟล์มีขนาดใหญ่เกิน {{maxMb}} MB",
  pendingError: "รองรับเฉพาะไฟล์รูปภาพ JPEG, PNG, หรือ WebP เท่านั้น",
} as const;

export const validationStudentIdMessages = {
  error: "รหัสนักศึกษาต้องเป็นตัวเลข 11 หลัก",
} as const;

export const validationTreasuryEntryMessages = {
  error: "ประเภทรายการไม่ถูกต้อง",
  pleaseError: "กรุณาระบุชื่อรายการ",
  error2: "ชื่อรายการต้องไม่เกิน 200 ตัวอักษร",
  error3: "จำนวนเงินต้องเป็นตัวเลขมากกว่า 0 และมีทศนิยมไม่เกิน 2 ตำแหน่ง",
  error4: "วันที่รายการไม่ถูกต้อง",
  error5: "วันที่รายการต้องไม่เกินวันนี้",
  error6: "หมายเหตุต้องไม่เกิน 1,000 ตัวอักษร",
} as const;
