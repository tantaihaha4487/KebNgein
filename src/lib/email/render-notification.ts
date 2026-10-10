import { renderEmailTemplate } from "@/lib/email/template";
import { splitBalanceApplied } from "@/lib/billing/balance-breakdown";
import { formatBaht } from "@/lib/validation/amount";
import { formatDateTime } from "@/lib/format-date";
import type {
  CollectionNoticeTemplateData,
  PaymentRejectedTemplateData,
  AdminSlipSubmittedTemplateData,
  CreditAvailableTemplateData,
} from "@/lib/notifications/enqueue";

import { escapeHtml, textToHtml, detailRows, amountPanel, emailLayout } from "@/lib/email/html-layout";
export { escapeHtml } from "@/lib/email/html-layout";

/**
 * Content-ID of the inline PromptPay QR attachment. Mail clients (Gmail, Outlook, Apple Mail)
 * strip `data:` URI images, which is why the QR must travel as a real inline attachment
 * referenced with `cid:` rather than being base64-inlined into the src attribute.
 */
export const PROMPTPAY_QR_CID = "promptpay-qr";

/**
 * Internal attachment format uses REST-style names. sendEmail() explicitly converts
 * these to the Resend SDK's contentType/contentId options before sending.
 */
export type EmailAttachment = {
  filename: string;
  content: Buffer;
  content_type: string;
  /** Set => sent as an inline attachment, referenced from the HTML as `cid:<content_id>`. */
  content_id?: string;
};

export type RenderedEmail = { subject: string; html: string; text: string; attachments?: EmailAttachment[] };

/** Requirement §19.2/§19.4: renders the admin-editable global template for a collection notice, with the PromptPay QR embedded inline. */
export function renderCollectionNoticeEmail(
  template: { subject: string; body: string },
  data: CollectionNoticeTemplateData,
  settings: { promptPayId: string; appDisplayName: string },
  qrPng: Buffer | null
): RenderedEmail {
  const breakdown = splitBalanceApplied(data.balanceAppliedSatang);
  const values: Record<string, string> = {
    memberName: data.memberName,
    amount: formatBaht(data.netAmountDueSatang),
    originalAmount: formatBaht(data.originalAmountSatang),
    creditApplied: formatBaht(breakdown.creditAppliedSatang),
    carriedDebt: formatBaht(breakdown.carriedDebtSatang),
    balanceApplied: formatBaht(data.balanceAppliedSatang),
    netAmountDue: formatBaht(data.netAmountDueSatang),
    collectionTitle: data.collectionTitle,
    reason: data.reason,
    dueDate: formatDateTime(new Date(data.dueDate)),
    paymentUrl: data.paymentUrl,
    promptPayId: settings.promptPayId,
    appName: settings.appDisplayName,
    studentId: data.studentId,
  };

  const rendered = renderEmailTemplate(template.subject, template.body, values);
  const qrBlock = qrPng
    ? `<div style="text-align:center;margin:24px 0"><img src="cid:${PROMPTPAY_QR_CID}" alt="คิวอาร์โค้ดสำหรับชำระผ่าน PromptPay" width="240" height="240" style="display:block;width:240px;max-width:100%;height:auto;margin:0 auto" /></div>`
    : "";
  const htmlBody = `<p style="margin:0">มีรายการเก็บเงินใหม่ให้ตรวจสอบ</p>${amountPanel("ยอดที่ต้องจ่ายครั้งนี้", values.netAmountDue)}${detailRows([
    ["ยอดเรียกเก็บรอบนี้", `${values.originalAmount} บาท`],
    ["เครดิตที่ใช้", `${values.creditApplied} บาท`],
    ["ยอดค้างยกมา", `${values.carriedDebt} บาท`],
    ["กำหนดชำระ", values.dueDate],
  ])}<p style="margin:24px 0 8px;font-weight:600">รายละเอียดจากผู้ดูแล</p><div style="font-size:14px;color:#475569">${textToHtml(rendered.body)}</div>${qrBlock}<p style="font-size:14px;margin:24px 0 0">ชำระผ่าน PromptPay: <strong>${escapeHtml(settings.promptPayId)}</strong><br>ตรวจสอบชื่อผู้รับและยอดเงินก่อนยืนยันการโอน แล้วอัปโหลดสลิปในระบบด้วย</p>`;

  return {
    subject: rendered.subject,
    text: rendered.body,
    html: emailLayout({ appName: settings.appDisplayName, preheader: `${data.collectionTitle} · ${values.netAmountDue} บาท · ${values.dueDate}`, eyebrow: "รายการเก็บเงินใหม่", title: data.collectionTitle, bodyHtml: htmlBody, actionUrl: data.paymentUrl, actionLabel: "ดูรายการและอัปโหลดสลิป" }),
    attachments: qrPng
      ? [{ filename: "promptpay-qr.png", content: qrPng, content_type: "image/png", content_id: PROMPTPAY_QR_CID }]
      : undefined,
  };
}

/** Manual resend uses the same template and QR rendering as the original collection notice. */
export const renderManualResendEmail = renderCollectionNoticeEmail;

/** Requirement §17.5: fixed (non-customizable) rejection notice to the member. */
export function renderPaymentRejectedEmail(data: PaymentRejectedTemplateData): RenderedEmail {
  const text = `สวัสดี ${data.memberName}

สลิปที่คุณส่งสำหรับรายการ "${data.collectionTitle}" ถูกปฏิเสธ

เหตุผล: ${data.rejectionReason}

ตรวจสอบและส่งสลิปใหม่ได้ที่: ${data.paymentUrl}`;

  return {
    subject: `เก็บเงิน: สลิปสำหรับ "${data.collectionTitle}" ถูกปฏิเสธ`,
    text,
    html: emailLayout({ preheader: `กรุณาตรวจสอบสลิปสำหรับ ${data.collectionTitle}`, eyebrow: "! สลิปต้องแก้ไข", title: "ตรวจสอบอีกนิด แล้วส่งใหม่ได้เลย", bodyHtml: `<p style="margin:0 0 24px">สวัสดี ${escapeHtml(data.memberName)}</p>${detailRows([["รายการ", data.collectionTitle], ["เหตุผลที่ปฏิเสธ", data.rejectionReason]])}<p style="margin:24px 0 0">ตรวจสอบรายละเอียด แล้วส่งสลิปใหม่ได้ที่หน้ารายการ</p>`, actionUrl: data.paymentUrl, actionLabel: "ตรวจสอบและส่งสลิปใหม่" }),
  };
}

/**
 * Requirement §18.6: fixed (non-customizable) notice that a member's credit can be spent on
 * an outstanding payment. Deliberately action-free — applying credit is a web-only action, so
 * this only points at the payment page rather than carrying a one-click apply link, which
 * would be an unauthenticated state change from an inbox.
 */
export function renderCreditAvailableEmail(data: CreditAvailableTemplateData): RenderedEmail {
  const openList = data.openPayments
    .map((p) => `- ${p.collectionTitle}  ${formatBaht(p.netAmountDueSatang)} บาท`)
    .join("\n");

  const text = `สวัสดี ${data.memberName}

คุณมีเครดิตคงเหลือ ${formatBaht(data.balanceSatang)} บาท

รายการที่ยังค้างชำระ:
${openList}

ใช้เครดิตจ่ายรายการค้างได้ที่: ${data.paymentUrl}`;

  return {
    subject: `เก็บเงิน: คุณมีเครดิตคงเหลือ ${formatBaht(data.balanceSatang)} บาท`,
    text,
    html: emailLayout({ preheader: `เครดิตคงเหลือ ${formatBaht(data.balanceSatang)} บาท`, eyebrow: "เครดิตพร้อมใช้", title: "มีเครดิต ใช้จ่ายรายการที่ค้างอยู่ได้เลย", bodyHtml: `<p style="margin:0">สวัสดี ${escapeHtml(data.memberName)}</p>${amountPanel("เครดิตคงเหลือของคุณ", formatBaht(data.balanceSatang))}<p style="margin:0 0 8px;font-weight:600">รายการที่ยังค้างชำระ</p>${detailRows(data.openPayments.map((p) => [p.collectionTitle, `${formatBaht(p.netAmountDueSatang)} บาท`]))}<p style="margin:24px 0 0">กดปุ่มด้านล่างเพื่อเลือกใช้เครดิตกับรายการที่ต้องการ</p>`, actionUrl: data.paymentUrl, actionLabel: "ดูรายการและเลือกใช้เครดิต" }),
  };
}

/** Requirement §17.6: fixed (non-customizable) notice to admins when a member submits a slip. */
export function renderAdminSlipSubmittedEmail(data: AdminSlipSubmittedTemplateData): RenderedEmail {
  const text = `สลิปใหม่รอตรวจสอบ

สมาชิก: ${data.memberName}
รายการ: ${data.collectionTitle}
ยอดที่แจ้งโอน: ${formatBaht(data.submittedPaidAmountSatang)} บาท

ตรวจสอบได้ที่: ${data.reviewUrl}`;

  return {
    subject: `เก็บเงิน: สลิปใหม่รอตรวจสอบ - ${data.collectionTitle}`,
    text,
    html: emailLayout({ preheader: `${data.memberName} ส่งสลิปสำหรับ ${data.collectionTitle}`, eyebrow: "◷ รอตรวจสอบสลิป", title: "สลิปใหม่มาแล้ว", bodyHtml: `${amountPanel("ยอดที่สมาชิกแจ้งโอน", formatBaht(data.submittedPaidAmountSatang))}${detailRows([["สมาชิก", data.memberName], ["รายการ", data.collectionTitle]])}<p style="margin:24px 0 0">ตรวจสอบสลิปและยอดโอนก่อนอนุมัติในระบบ</p>`, actionUrl: data.reviewUrl, actionLabel: "เปิดหน้าตรวจสอบสลิป" }),
  };
}
