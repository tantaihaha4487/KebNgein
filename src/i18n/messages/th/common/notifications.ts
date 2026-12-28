export const notificationsProcessQueueMessages = {
  eXPIREDLEASEERROR: "งานค้างในสถานะกำลังส่งเกินกำหนด (lease หมดอายุ)",
  slipNoLongerPending: "สลิปในรอบแจ้งเตือนนี้ไม่อยู่ในสถานะรอตรวจแล้ว",
  slipRecipientUnauthorized: "ผู้รับไม่มีสิทธิ์ตรวจสลิปของรุ่นนี้แล้ว",
} as const;
