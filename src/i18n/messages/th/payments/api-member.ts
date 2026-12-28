export const apiMemberPaymentsPaymentIdApplyCreditRouteMessages = {
  notFoundError: "ไม่พบรายการที่ต้องชำระ",
  error: "รายการนี้เพิ่งถูกยกเลิกหรืออัปเดต กรุณารีเฟรชหน้า",
} as const;

export const apiMemberPaymentsPaymentIdSlipRouteMessages = {
  notFoundError: "ไม่พบรายการที่ต้องชำระ",
  error: "รายการนี้ถูกยกเลิกแล้ว ไม่สามารถส่งหรือแทนที่สลิปได้",
  loadingError: "กำลังตั้งยอดเรียกเก็บเงิน กรุณารีเฟรชแล้วลองใหม่",
  error2: "รายการนี้ชำระเงินแล้ว",
  pleaseError: "กรุณาแนบไฟล์สลิป",
  error3: "ไฟล์มีขนาดใหญ่เกิน {{SLIP_MAX_SIZE_MB}} MB",
  pleaseError2: "กรุณากรอกยอดที่จ่ายให้ถูกต้อง",
  error4: "รายการนี้เพิ่งถูกยกเลิกหรืออัปเดต กรุณารีเฟรชหน้า",
  error5: "รายการนี้เพิ่งถูกตรวจสอบแล้ว กรุณารีเฟรชหน้า",
  error6: "รายการนี้เพิ่งถูกอัปเดต กรุณารีเฟรชหน้าแล้วลองใหม่",
  reviewUploadLimit: "ส่งสลิปใหม่ครบจำนวนครั้งแล้ว กรุณารอผลตรวจจากแอดมิน",
} as const;

export const apiQrRouteMessages = {
  changed: "ข้อมูลรายการนี้เปลี่ยนแล้ว QR เดิมใช้ไม่ได้ กลับไปโหลดหน้าจ่ายเงินใหม่ก่อนโอน",
} as const;
