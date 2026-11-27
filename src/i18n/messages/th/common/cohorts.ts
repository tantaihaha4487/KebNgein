export const cohortsAcademicYearMessages = {
  error: "ปีการศึกษาต้องเป็น พ.ศ. {{ACADEMIC_YEAR_MIN}}–{{ACADEMIC_YEAR_MAX}}",
  error2: "ปีการศึกษาถูกเปลี่ยนโดยผู้ดูแลคนอื่นแล้ว กรุณาโหลดข้อมูลใหม่",
} as const;

export const cohortsLabelMessages = {
  yearLabel: "ยังไม่เริ่มปี 1",
  yearLabel2: "ปี 5+",
  yearLabel3: "ปี {{yearLevel}}",
  cohortLabel: "รุ่น {{cohortCode}} · {{yearLabel}}{{value3}}",
  prefix: "รุ่น {{cohortCode}} · ",
} as const;

export const cohortsManageMessages = {
  notFoundError: "ไม่พบ{{label}}",
  error: "ชื่อรุ่นไม่ถูกต้อง",
  error2: "รหัสรุ่นต้องเป็นตัวเลข 2 หลัก",
  error3: "มีรุ่นนี้อยู่ในระบบแล้ว",
  cohort: "รุ่น",
  notFoundError2: "ไม่พบรุ่น",
  error4: "รุ่นนี้ถูกปิดการใช้งานแล้ว",
  error5: "รุ่นนี้เปิดใช้งานอยู่แล้ว",
} as const;
