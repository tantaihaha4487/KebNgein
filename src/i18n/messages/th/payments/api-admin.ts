export const apiAdminCohortPaymentsPaymentIdApproveRouteMessages = {
  notFoundError: "ไม่พบรายการที่ต้องตรวจสอบ",
  error: "ข้อมูลการตรวจสลิปไม่ถูกต้อง กรุณารีเฟรชหน้าแล้วลองใหม่",
  error2: "รายการนี้เพิ่งถูกยกเลิกหรืออัปเดต กรุณารีเฟรชหน้า",
} as const;

export const apiAdminCohortPaymentsPaymentIdRejectRouteMessages = {
  notFoundError: "ไม่พบรายการที่ต้องตรวจสอบ",
  error: "รายการนี้ถูกยกเลิกแล้ว ไม่สามารถตรวจสอบหรือเปลี่ยนสถานะได้",
  error2: "รายการนี้ไม่ได้อยู่ในสถานะรอตรวจสอบ",
  error3: "ข้อมูลการตรวจสลิปไม่ถูกต้อง กรุณารีเฟรชหน้าแล้วลองใหม่",
  error4: "รายการนี้เพิ่งถูกยกเลิกหรืออัปเดต กรุณารีเฟรชหน้า",
  error5: "รายการนี้เพิ่งถูกตรวจสอบไปแล้ว กรุณารีเฟรชหน้า",
} as const;

export const apiAdminCohortPaymentsPaymentIdResendNoticeRouteMessages = {
  notFoundError: "ไม่พบรายการชำระเงิน",
  error: "รายการนี้ถูกยกเลิกแล้ว ไม่สามารถส่งอีเมลแจ้งเตือนได้",
  notFoundError2: "ไม่พบข้อมูลสมาชิกหรือรายการเก็บเงิน",
  error2: "สมาชิกไม่มีอีเมลสำหรับรับแจ้งเตือน",
  error3: "รายการนี้เพิ่งถูกยกเลิกหรืออัปเดต กรุณารีเฟรชหน้า",
} as const;

export const apiAdminCohortPaymentsBulkApproveRouteMessages = {
  pleaseError: "กรุณาเลือกรายการที่ต้องการอนุมัติ",
  error: "รายการที่เลือกไม่ถูกต้อง",
  error2: "มีรายการที่เลือกถูกยกเลิกแล้ว กรุณานำออกจากรายการก่อนอนุมัติ",
  error3: "สลิปเปลี่ยนไปแล้ว กรุณารีเฟรชแล้วตรวจสอบอีกครั้ง",
  notFoundError: "ไม่พบรายการที่ต้องตรวจสอบ",
  error4: "รายการนี้ไม่ได้อยู่ในสถานะรอตรวจสอบ",
  notFoundError2: "ไม่พบสลิปที่ใช้งานอยู่ กรุณาตรวจสอบรายการนี้ด้วยตนเอง",
  error5: "ยอดไม่ตรงหรือสงสัยว่าสลิปซ้ำ กรุณาตรวจสอบรายการนี้ด้วยตนเอง",
  error6: "รายการนี้เพิ่งถูกยกเลิกหรืออัปเดต กรุณารีเฟรชหน้า",
} as const;

export const apiAdminCohortPaymentsPaymentIdVerifySlipRouteMessages = {
  notFoundError: "ไม่พบรายการชำระเงินหรือสลิปที่ใช้งานอยู่",
  providerDisabled: "ยังไม่ได้เปิดใช้งานบริการตรวจสลิปภายนอกใน System Settings",
  fileUnavailable: "ไม่พบไฟล์สลิปในระบบจัดเก็บ",
} as const;

export const apiAdminCohortCollectionsCollectionIdNotifyUnpaidRouteMessages = {
  notFoundError: "ไม่พบรายการเก็บเงิน",
  emailDisabled: "ยังไม่ได้เปิดใช้งานการส่งอีเมลในตั้งค่าระบบ",
  cancelledError: "รายการนี้ถูกยกเลิกแล้ว ไม่สามารถส่งอีเมลแจ้งเตือนได้",
  lockedError: "รายการนี้กำลังถูกแก้ไขหรือยกเลิก กรุณารอสักครู่แล้วลองใหม่",
} as const;
