export const dbModelsCohortGroupModelMessages = {
  defaultSubject: "เก็บเงิน: {collectionTitle} จำนวน {netAmountDue} บาท",
  defaultBody: "สวัสดี {memberName}\n\nมีรายการเก็บเงินใหม่: {collectionTitle}\n\nยอดเรียกเก็บรอบนี้: {originalAmount} บาท\nใช้เครดิต: {creditApplied} บาท\nยอดค้างจากรอบก่อน: {carriedDebt} บาท\nยอดที่ต้องจ่าย: {netAmountDue} บาท\n\nกำหนดจ่ายภายใน: {dueDate}\nเหตุผล: {reason}\n\nจ่ายผ่าน PromptPay: {promptPayId}\nเปิดหน้าจ่ายเงินและอัปโหลดสลิปได้ที่: {paymentUrl}\n\nจ่ายแล้วอย่าลืมอัปโหลดสลิปในระบบนะ\nขอบคุณมาก",
} as const;
