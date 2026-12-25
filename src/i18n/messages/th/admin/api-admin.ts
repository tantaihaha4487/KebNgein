export const apiAdminCohortBillingCyclesRouteMessages = {
  error: "รุ่นนี้ปิดการใช้งานแล้ว ไม่สามารถสร้างรอบเก็บเงินใหม่ได้",
} as const;

export const apiAdminCohortBillingCyclesRunDueRouteMessages = {
  error: "รุ่นนี้ปิดการใช้งานแล้ว ไม่สามารถรันรอบเก็บเงินได้",
} as const;

export const apiAdminCohortCollectionsCollectionIdCancelPreviewRouteMessages = {
  notFoundError: "ไม่พบรายการเก็บเงิน",
  error: "รายการข้ามรุ่นนี้ยกเลิกได้เฉพาะซูเปอร์แอดมิน",
} as const;

export const apiAdminCohortCollectionsCollectionIdCancelRouteMessages = {
  notFoundError: "ไม่พบรายการเก็บเงิน",
  error: "รายการข้ามรุ่นนี้ยกเลิกได้เฉพาะซูเปอร์แอดมิน",
  pleaseError: "กรุณาระบุเหตุผลและยืนยันตัวอย่างการคืนยอด",
  cancelError: "ยกเลิกรายการยังไม่เสร็จ กรุณาส่งคำขอเดิมซ้ำเพื่อดำเนินการต่อ",
} as const;

export const apiAdminCohortCollectionsCollectionIdEditPreviewRouteMessages = {
  notFoundError: "ไม่พบรายการเก็บเงิน",
  error: "รายการข้ามรุ่นนี้แก้ไขได้เฉพาะซูเปอร์แอดมิน",
  error2: "รายการเร่งด่วนต้องระบุเหตุผล",
} as const;

export const apiAdminCohortCollectionsCollectionIdExportRouteMessages = {
  queued: "รอคิว",
  processing: "กำลังส่ง",
  sent: "ส่งแล้ว",
  failed: "ล้มเหลว",
  cancel: "ยกเลิก",
  notFoundError: "ไม่พบรายการเก็บเงิน",
} as const;

export const apiAdminCohortCollectionsCollectionIdRouteMessages = {
  notFoundError: "ไม่พบรายการเก็บเงิน",
  error: "รายการข้ามรุ่นนี้แก้ไขได้เฉพาะซูเปอร์แอดมิน",
  pleaseError: "กรุณาตรวจสอบผลกระทบก่อนบันทึก",
  error2: "รายการเร่งด่วนต้องระบุเหตุผล",
} as const;

export const apiAdminCohortCollectionsUrgentPreviewRouteMessages = {
  error: "รุ่นนี้ปิดการใช้งานแล้ว ไม่สามารถสร้างรายการเก็บเงินใหม่ได้",
  memberName: "(ชื่อสมาชิกแต่ละคน)",
  creditApplied: "(เครดิตคงเหลือของแต่ละคน)",
  carriedDebt: "(ยอดค้างชำระของแต่ละคน)",
  balanceApplied: "(ตามยอดคงเหลือของแต่ละคน)",
  paymentUrl: "(ลิงก์เฉพาะของแต่ละคน)",
  promptPayId: "(ยังไม่ได้ตั้งค่า)",
  studentId: "(รหัสนักศึกษา)",
} as const;

export const apiAdminCohortCollectionsUrgentRouteMessages = {
  error: "รุ่นนี้ปิดการใช้งานแล้ว ไม่สามารถสร้างรายการเก็บเงินใหม่ได้",
} as const;

export const apiAdminCohortMembersUserIdGroupAdminRouteMessages = {
  notFoundError: "ไม่พบผู้ใช้ในรุ่นนี้",
  notFoundError2: "ไม่พบรุ่นนี้",
  error: "สถานะแอดมินรุ่นไม่ถูกต้อง",
} as const;

export const apiAdminCohortSettingsRouteMessages = {
  error: "การตั้งค่าระบบต้องจัดการที่หน้าตั้งค่าระบบ",
  error2: "ข้อมูลการตั้งค่าไม่ถูกต้อง",
  error3: "วันครบกำหนดเริ่มต้นไม่ถูกต้อง",
  error4: "เวลาส่งรอบเก็บเงินไม่ถูกต้อง (HH:MM)",
  error5: "ยอดยกมาต้องเป็นตัวเลขตั้งแต่ 0 บาทขึ้นไป และมีทศนิยมไม่เกิน 2 ตำแหน่ง",
  promptPayRequired: "กรุณากรอก PromptPay ID ก่อนเปิดใช้ PromptPay",
  bankAccountRequired: "กรุณากรอกข้อมูลบัญชีธนาคารให้ครบก่อนเปิดใช้การโอนผ่านธนาคาร",
  settingsChanged: "มีการเปลี่ยนการตั้งค่ารุ่นนี้ กรุณาโหลดหน้าใหม่แล้วลองอีกครั้ง",
  settingsAuditPending: "ระบบกำลังบันทึกประวัติการตั้งค่าก่อนหน้า กรุณาลองอีกครั้ง",
} as const;

export const apiAdminCohortTreasuryEntriesEntryIdVoidRouteMessages = {
  error: "รหัสรายการไม่ถูกต้อง",
  pleaseError: "กรุณาระบุเหตุผลที่ยกเลิกรายการ",
  error2: "รายการนี้ถูกยกเลิกไปแล้วหรือไม่พบรายการ",
} as const;

export const apiAdminCohortTreasuryEntriesRouteMessages = {
  error: "ไฟล์ใบเสร็จไม่ถูกต้อง",
  error2: "ไฟล์ใบเสร็จต้องมีขนาดไม่เกิน 4 MB",
} as const;

export const apiAdminSystemAcademicYearRouteMessages = {
  error: "ปีการศึกษาต้องเป็นตัวเลข พ.ศ.",
  error2: "คำสั่งไม่ถูกต้อง",
} as const;

export const apiAdminSystemAdminsGroupsRouteMessages = {
  notFoundError: "ไม่พบรุ่น",
  error: "ข้อมูลสิทธิ์ไม่ถูกต้อง",
} as const;

export const apiAdminSystemAdminsSuperRouteMessages = {
  pleaseError: "กรุณาเลือกผู้ใช้",
} as const;

export const apiAdminSystemBatchesBatchInputMessages = {
  pleaseError: "กรุณาระบุหัวข้อรายการและเหตุผล",
  error: "จำนวนเงินไม่ถูกต้อง",
  error2: "วันครบกำหนดไม่ถูกต้อง",
  error3: "รายชื่อรุ่นไม่ถูกต้อง",
  error4: "รหัสรายการชุดไม่ถูกต้อง",
} as const;

export const apiAdminSystemBatchesPostHandlerMessages = {
  cohortCode: "ไม่ทราบรุ่น",
} as const;

export const apiAdminSystemBatchesPreviewHandlerMessages = {
  notFoundError: "ไม่พบรุ่นที่เลือก",
  memberName: "(ชื่อสมาชิกแต่ละคน)",
  creditApplied: "(เครดิตคงเหลือของแต่ละคน)",
  carriedDebt: "(ยอดค้างชำระของแต่ละคน)",
  balanceApplied: "(ตามยอดคงเหลือของแต่ละคน)",
  paymentUrl: "(ลิงก์เฉพาะของแต่ละคน)",
  promptPayId: "(ยังไม่ได้ตั้งค่า)",
  studentId: "(รหัสนักศึกษา)",
} as const;

export const apiAdminSystemBatchesRouteMessages = {
  createdBy: "ไม่พบข้อมูลผู้สร้าง",
  cohortCode: "ไม่ทราบรุ่น",
} as const;

export const apiAdminSystemCohortsGroupIdRouteMessages = {
  error: "ชื่อรุ่นไม่ถูกต้อง",
  note: "รอบเก็บเงินยังคงหยุดอยู่ ต้องเปิดแต่ละรอบด้วยตนเอง",
  error2: "คำสั่งไม่ถูกต้อง",
} as const;

export const apiAdminSystemCohortsRouteMessages = {
  error: "ข้อมูลรุ่นไม่ถูกต้อง",
} as const;

export const apiAdminSystemSettingsRouteMessages = {
  error: "ข้อมูลการตั้งค่าไม่ถูกต้อง",
  error2: "ชื่อแอปต้องมี 1–60 ตัวอักษร",
  emptyError: "ไม่มีการตั้งค่าที่ต้องการบันทึก",
} as const;

export const apiAdminSystemSlipVerificationRouteMessages = {
  invalidInput: "ข้อมูลการตั้งค่าตรวจสลิปไม่ถูกต้อง",
  invalidProvider: "ผู้ให้บริการตรวจสลิปไม่ถูกต้อง",
  invalidTimeout: "ค่า Timeout ต้องอยู่ระหว่าง 2,000–10,000 มิลลิวินาที",
  encryptionKeyMissing: "ยังไม่ได้ตั้งค่า SLIP_API_ENCRYPTION_KEY (อย่างน้อย 32 ตัวอักษร) ใน environment ของเซิร์ฟเวอร์ จึงยังไม่สามารถบันทึกคีย์หรือเปิดใช้งานได้",
  branchIdRequired: "กรุณากรอก Branch ID ของ SlipOK",
  apiKeyRequired: "กรุณากรอก API Key / Access Token สำหรับผู้ให้บริการที่เลือก",
  apiKeyRequiredForNewProvider: "กรุณากรอก API Key ใหม่เมื่อเปลี่ยนผู้ให้บริการ (ระบบไม่อนุญาตให้ใช้คีย์เดิมข้ามผู้ให้บริการ)",
  customDisabled: "Custom Endpoint ถูกปิดใช้งานชั่วคราวจนกว่าจะมีระบบบังคับปลายทางขาออกครบถ้วน",
  invalidAuthHeader: "ชื่อ Header สำหรับยืนยันตัวตนไม่ถูกต้อง",
  ssrfInvalidUrl: "Custom Endpoint URL ไม่ถูกต้อง",
  ssrfHttpsRequired: "Custom Endpoint ต้องใช้ HTTPS เท่านั้น",
  ssrfCredentialsForbidden: "ไม่อนุญาตให้ใส่ชื่อผู้ใช้หรือรหัสผ่านใน URL",
  ssrfForbiddenHost: "ไม่อนุญาตให้เชื่อมต่อไปยัง localhost หรือโฮสต์ภายในระบบ",
  ssrfPrivateIp: "ไม่อนุญาตให้เชื่อมต่อไปยัง IP ส่วนตัวหรือ IP ภายในเครือข่าย (SSRF Guard)",
  ssrfDnsFailed: "ไม่สามารถแปลงชื่อโดเมนของ Custom Endpoint ได้",
  testProviderDisabled: "กรุณาเลือกผู้ให้บริการก่อนทดสอบการเชื่อมต่อ",
  testSuccess: "เชื่อมต่อผู้ให้บริการสำเร็จ",
  testTimeout: "การทดสอบการเชื่อมต่อหมดเวลา (Timeout)",
  testRedirectBlocked: "ปลายทางตอบกลับเป็น Redirect ซึ่งระบบไม่อนุญาตเพื่อความปลอดภัย",
  testFailedHttp: "การเชื่อมต่อล้มเหลว (HTTP {{statusCode}})",
  testFailedNetwork: "เชื่อมต่อปลายทางไม่ได้ ตรวจ URL หรือเครือข่ายแล้วลองอีกครั้ง",
} as const;

export const apiAdminSystemStudentsStudentRecordIdMoveRouteMessages = {
  pleaseError: "กรุณาเลือกรุ่นปลายทาง",
} as const;

export const apiAdminSystemStudentsImportRegRouteMessages = {
  message: "คำขอไม่ถูกต้อง",
  pleaseMessage: "กรุณาเลือกไฟล์จาก REG",
  message2: "ไฟล์ต้องมีขนาดไม่เกิน 5 MB",
} as const;

export const apiAdminSystemStudentsImportRouteMessages = {
  pleaseMessage: "กรุณาเลือกไฟล์ CSV",
  message: "ไฟล์ CSV ต้องมีขนาดไม่เกิน 2 MB",
  message2: "ยังไม่มีรุ่น {{cohortCode}} กรุณาสร้างรุ่นก่อน",
  message3: "รหัสนักศึกษามีอยู่ในระบบแล้ว: {{studentId}}",
} as const;
