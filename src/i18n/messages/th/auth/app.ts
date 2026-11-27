export const onboardingOnboardingCohortClosedPageMessages = {
  accountLabel: "บัญชี Google",
  copy: "รุ่นนี้ปิดการใช้งานแล้ว",
  copy2: "หากข้อมูลคลาดเคลื่อน ติดต่อแอดมินรุ่น",
} as const;

export const onboardingOnboardingDisabledPageMessages = {
  accountLabel: "บัญชี Google",
  copy: "บัญชีถูกปิดใช้งาน",
  copy2: "ติดต่อแอดมินรุ่น หรือเปลี่ยนบัญชี Google",
} as const;

export const onboardingOnboardingPageMessages = {
  accountLabel: "บัญชี Google",
  copy: "ยินยอมนโยบายความเป็นส่วนตัว (PDPA)",
  copy2: "ตรวจสอบข้อมูลที่เก็บและใช้ก่อนให้ความยินยอม",
  ariaLabel: "สรุปการใช้ข้อมูลส่วนบุคคล",
  copy3: "สรุปก่อนให้ความยินยอม",
  copy4: "เก็บบัญชี Google อีเมล ชื่อ รหัสนักศึกษา รายการเก็บเงิน สถานะการจ่าย และสลิป",
  copy5: "แอดมินใช้ข้อมูลยืนยันตัวตน ติดตามการจ่าย ตรวจสลิป และทำรายงาน",
  copy6: "ยินยอมเมื่อพร้อม · ยังไม่ระบุระยะเวลาเก็บหรือช่องทางติดต่อแอดมิน และยังไม่มีวิธีขอลบหรือส่งออกข้อมูลในแอป",
  copy7: "อ่านข้อความฉบับเต็ม",
  ariaLabel2: "ข้อความแจ้งการเก็บและใช้ข้อมูลส่วนบุคคล",
} as const;

export const onboardingOnboardingPendingPageMessages = {
  accountLabel: "บัญชี Google",
  pending: "รอแอดมินตรวจสอบ",
  copy: "เมื่อแอดมินอนุมัติ คุณจะเข้าใช้งานได้ทันที",
} as const;

export const onboardingOnboardingRejectedPageMessages = {
  accountLabel: "บัญชี Google",
  copy: "คำขอไม่ผ่าน",
  text: "เหตุผล: {{rejectionReason}}",
  text2: "แอดมินไม่อนุมัติคำขอ",
  studentId: "รหัสนักศึกษา",
  copy2: "11 หลัก เช่น 65123456789 · เลข 2 หลักแรกต้องตรงกับรุ่น",
  submit: "ส่งอีกครั้ง",
} as const;

export const onboardingOnboardingStudentIdPageMessages = {
  accountLabel: "บัญชี Google",
  copy: "กรอกรหัสนักศึกษา",
  studentId: "รหัสนักศึกษา",
  copy2: " หลัก เช่น 65123456789",
  copy3: "ถัดไป",
} as const;

export const authErrorPageMessages = {
  emailNotVerified: "อีเมล Google ของคุณยังไม่ได้ยืนยัน กรุณายืนยันอีเมลกับ Google แล้วลองเข้าสู่ระบบอีกครั้ง",
  accessDenied: "ไม่สามารถเข้าสู่ระบบได้ กรุณาลองใหม่อีกครั้ง หรือติดต่อผู้ดูแลระบบ",
  serverError: "ระบบเข้าสู่ระบบขัดข้องชั่วคราว กรุณาลองใหม่ภายหลัง",
  accountEmailConflict: "อีเมลนี้ถูกใช้กับบัญชีอื่นในระบบแล้ว กรุณาติดต่อผู้ดูแลระบบ",
  verification: "ลิงก์ยืนยันตัวตนหมดอายุหรือไม่ถูกต้อง กรุณาลองเข้าสู่ระบบใหม่",
  signIn: "เข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่อีกครั้ง",
  signIn2: "เข้าสู่ระบบไม่สำเร็จ",
  copy: "กลับไปหน้าเข้าสู่ระบบ",
} as const;
