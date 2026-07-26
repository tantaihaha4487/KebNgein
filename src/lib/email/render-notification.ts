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

/** Escapes user/admin-entered text (collection titles, reasons, names) before it goes into HTML email. */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Plain-text body -> minimal HTML body: escape, then turn newlines into <br>. */
function textToHtml(text: string): string {
  return escapeHtml(text).replace(/\n/g, "<br>\n");
}

/**
 * Content-ID of the inline PromptPay QR attachment. Mail clients (Gmail, Outlook, Apple Mail)
 * strip `data:` URI images, which is why the QR must travel as a real inline attachment
 * referenced with `cid:` rather than being base64-inlined into the src attribute.
 */
export const PROMPTPAY_QR_CID = "promptpay-qr";

/**
 * Field names are Resend's wire format (`EmailApiAttachment`), which is snake_case — they are
 * forwarded to `resend.emails.send` verbatim. camelCase here type-checks fine (excess-property
 * checks don't apply once this is passed as a typed value rather than an object literal) but the
 * API silently drops the unrecognised keys, so the QR ships with no Content-ID and every
 * `cid:` reference in the HTML resolves to a broken image.
 */
export type EmailAttachment = {
  filename: string;
  content: Buffer;
  content_type: string;
  /** Set => sent as an inline attachment, referenced from the HTML as `cid:<content_id>`. */
  content_id?: string;
};

function wrapEmailHtml(bodyHtml: string, hasQr = false): string {
  const qrBlock = hasQr
    ? `<p><img src="cid:${PROMPTPAY_QR_CID}" alt="PromptPay QR" width="240" height="240" style="display:block;margin:16px 0" /></p>`
    : "";
  return `<div style="font-family:sans-serif;font-size:14px;line-height:1.6;color:#111">${bodyHtml}${qrBlock}</div>`;
}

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
  const escapedValues = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, escapeHtml(v)]));
  const htmlBody = renderEmailTemplate(template.subject, template.body, escapedValues).body.replace(/\n/g, "<br>\n");

  return {
    subject: rendered.subject,
    text: rendered.body,
    html: wrapEmailHtml(htmlBody, qrPng != null),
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

กรุณาตรวจสอบและส่งสลิปใหม่ได้ที่: ${data.paymentUrl}`;

  return {
    subject: `เก็บเงิน: สลิปสำหรับ "${data.collectionTitle}" ถูกปฏิเสธ`,
    text,
    html: wrapEmailHtml(textToHtml(text)),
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

สามารถใช้เครดิตแทนการโอนได้ที่หน้าเว็บ: ${data.paymentUrl}`;

  return {
    subject: `เก็บเงิน: คุณมีเครดิตคงเหลือ ${formatBaht(data.balanceSatang)} บาท`,
    text,
    html: wrapEmailHtml(textToHtml(text)),
  };
}

/** Requirement §17.6: fixed (non-customizable) notice to admins when a member submits a slip. */
export function renderAdminSlipSubmittedEmail(data: AdminSlipSubmittedTemplateData): RenderedEmail {
  const text = `มีการส่งสลิปใหม่

สมาชิก: ${data.memberName}
รายการ: ${data.collectionTitle}
ยอดที่แจ้งโอน: ${formatBaht(data.submittedPaidAmountSatang)} บาท

ตรวจสอบได้ที่: ${data.reviewUrl}`;

  return {
    subject: `เก็บเงิน: สลิปใหม่รอตรวจสอบ - ${data.collectionTitle}`,
    text,
    html: wrapEmailHtml(textToHtml(text)),
  };
}
