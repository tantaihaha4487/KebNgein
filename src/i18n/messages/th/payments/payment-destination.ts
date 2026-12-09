export const paymentDestinationMessages = {
  cohortNoChannel: "รุ่นนี้ยังไม่ได้เปิดช่องทางรับเงิน เปิด PromptPay หรือบัญชีธนาคารในหน้าตั้งค่ารุ่นก่อน",
  systemNoChannel: "ยังไม่ได้เปิดบัญชีกลาง ให้ Super admin เปิดในหน้าตั้งค่าระบบก่อน",
  promptPayIncomplete: "PromptPay ที่เปิดไว้ยังไม่มีหมายเลขที่ถูกต้องหรือชื่อบัญชีผู้รับ แก้ในหน้าตั้งค่าก่อน",
  bankIncomplete: "บัญชีธนาคารที่เปิดไว้ยังกรอกชื่อธนาคาร เลขบัญชี หรือชื่อบัญชีไม่ครบ แก้ในหน้าตั้งค่าก่อน",
  invalidSource: "ช่องทางรับเงินที่เลือกไม่ถูกต้อง",
  invalidHash: "ข้อมูลยืนยันช่องทางรับเงินไม่ถูกต้อง",
  invalidRequestId: "รหัสคำขอไม่ถูกต้อง",
  requestIdRequired: "ไม่พบรหัสคำขอ โหลดตัวอย่างใหม่แล้วยืนยันอีกครั้ง",
  changed: "ช่องทางรับเงินเปลี่ยนไปหลังจากดูตัวอย่าง ตรวจตัวอย่างใหม่แล้วยืนยันอีกครั้ง",
  unavailable: "ยังใช้ช่องทางรับเงินที่เลือกไม่ได้ แก้การตั้งค่าหรือเลือกช่องทางอื่น",
} as const;

export const apiAdminSystemPaymentChannelsMessages = {
  invalidInput: "ข้อมูลบัญชีกลางไม่ถูกต้อง",
  promptPayRequired: "กรอกหมายเลข PromptPay ก่อนเปิดใช้",
  promptPayRecipientRequired: "กรอกชื่อบัญชีผู้รับ PromptPay ก่อนเปิดใช้",
  bankAccountRequired: "กรอกชื่อธนาคาร เลขบัญชี และชื่อบัญชีให้ครบก่อนเปิดใช้",
  settingsChanged: "บัญชีกลางถูกแก้ไขระหว่างนี้ โหลดค่าล่าสุดแล้วลองบันทึกอีกครั้ง",
  auditPending: "ยังบันทึกประวัติการแก้ไขครั้งก่อนไม่เสร็จ ลองอีกครั้งในอีกสักครู่",
} as const;
