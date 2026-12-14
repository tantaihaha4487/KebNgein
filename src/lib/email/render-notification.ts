import { emailRenderNotificationMessages as messages } from "@/i18n/messages/th/email/email";
import { formatMessage } from "@/i18n/format-message";

import { SAMPLE_PLACEHOLDER_VALUES } from "@/lib/email/template";
import {
  renderCollectionNoticeTemplate,
  type CollectionNoticeDestinations,
  type CollectionNoticePaymentChannels,
} from "@/lib/email/collection-notice-template";
import { BANK_LOGO_PNG_BASE64 } from "@/lib/email/bank-logo-png";
import { BANK_PASSBOOK_RESPONSIVE_CSS, renderBankPassbook } from "@/lib/email/bank-passbook";
import { COLLECTION_EMAIL_SAMPLE_QR } from "@/lib/email/preview-qr";
import { splitBalanceApplied } from "@/lib/billing/balance-breakdown";
import { formatBaht } from "@/lib/validation/amount";
import { getThaiBankCode, hasConfiguredBankAccount, THAI_BANK_LOGO_COLORS } from "@/lib/validation/bank-account";
import { formatDateTime } from "@/lib/format-date";
import type {
  CollectionNoticeTemplateData,
  PaymentRejectedTemplateData,
  AdminSlipSubmittedTemplateData,
  CreditAvailableTemplateData,
} from "@/lib/notifications/enqueue";

import { escapeHtml, textToHtml, detailRows, amountPanel, slipReasonPanel, emailLayout } from "@/lib/email/html-layout";
import { emailSpacing as space, emailTheme as theme, emailType as type } from "@/lib/email/visual-theme";
export { escapeHtml } from "@/lib/email/html-layout";
export type { CollectionNoticeDestinations, CollectionNoticePaymentChannels } from "@/lib/email/collection-notice-template";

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

type CollectionNoticeTemplate = { subject: string; body: string };

type CollectionNoticeSettings = CollectionNoticePaymentChannels & { appDisplayName: string };
type CollectionNoticePresentation = {
  showPromptPayQr: boolean;
  preview?: boolean;
  bankLogo?: { src: string; background: string };
  knownDestinations?: readonly CollectionNoticeDestinations[];
  useConfirmedDestination?: boolean;
};

function getCollectionBankLogo(settings: CollectionNoticePaymentChannels) {
  if (!hasConfiguredBankAccount(settings)) return undefined;
  const code = getThaiBankCode(settings.bankName ?? "");
  if (!code) return undefined;
  return {
    contentId: `bank-logo-${code}`,
    background: THAI_BANK_LOGO_COLORS[code],
    png: BANK_LOGO_PNG_BASE64[code],
  };
}

const previewSample: CollectionNoticeTemplateData = {
  memberName: SAMPLE_PLACEHOLDER_VALUES.memberName,
  collectionTitle: SAMPLE_PLACEHOLDER_VALUES.collectionTitle,
  cycleName: SAMPLE_PLACEHOLDER_VALUES.cycleName,
  reason: SAMPLE_PLACEHOLDER_VALUES.reason,
  dueDate: "2026-12-31T10:00:00.000Z",
  originalAmountSatang: 50000,
  balanceAppliedSatang: 5000,
  netAmountDueSatang: 45000,
  studentId: SAMPLE_PLACEHOLDER_VALUES.studentId,
  paymentUrl: SAMPLE_PLACEHOLDER_VALUES.paymentUrl,
};

/** Requirement §19.2/§19.4: renders the admin-editable global template for a collection notice, with the PromptPay QR embedded inline. */
export function renderCollectionNoticeEmail(
  template: CollectionNoticeTemplate,
  data: CollectionNoticeTemplateData,
  settings: CollectionNoticeSettings,
  qrPng: Buffer | null,
  knownDestinations?: readonly CollectionNoticeDestinations[],
  useConfirmedDestination = false,
): RenderedEmail {
  const promptPayQr = settings.promptPayEnabled !== false && settings.promptPayId.trim() ? qrPng : null;
  const bankLogo = getCollectionBankLogo(settings);
  const attachments: EmailAttachment[] = [];
  if (promptPayQr) {
    attachments.push({ filename: "promptpay-qr.png", content: promptPayQr, content_type: "image/png", content_id: PROMPTPAY_QR_CID });
  }
  if (bankLogo) {
    attachments.push({
      filename: `${bankLogo.contentId}.png`,
      content: Buffer.from(bankLogo.png, "base64"),
      content_type: "image/png",
      content_id: bankLogo.contentId,
    });
  }

  return {
    ...renderCollectionNotice(template, data, settings, {
      showPromptPayQr: Boolean(promptPayQr),
      bankLogo: bankLogo && { src: `cid:${bankLogo.contentId}`, background: bankLogo.background },
      knownDestinations,
      useConfirmedDestination,
    }),
    attachments: attachments.length > 0 ? attachments : undefined,
  };
}

/** Render a collection notice with demo data, masked identifiers and an inert sample QR. */
export function renderCollectionNoticePreview(
  template: CollectionNoticeTemplate,
  settings: CollectionNoticeSettings,
  knownDestinations?: readonly CollectionNoticeDestinations[],
): Omit<RenderedEmail, "attachments"> {
  const bankLogo = getCollectionBankLogo(settings);
  return renderCollectionNotice(template, previewSample, settings, {
    showPromptPayQr: settings.promptPayEnabled !== false && Boolean(settings.promptPayId.trim()),
    preview: true,
    bankLogo: bankLogo && { src: `data:image/png;base64,${bankLogo.png}`, background: bankLogo.background },
    knownDestinations,
  });
}

function renderCollectionNotice(
  template: CollectionNoticeTemplate,
  data: CollectionNoticeTemplateData,
  settings: CollectionNoticeSettings,
  { showPromptPayQr, preview = false, bankLogo, knownDestinations, useConfirmedDestination }: CollectionNoticePresentation,
): Omit<RenderedEmail, "attachments"> {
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
    appName: settings.appDisplayName,
    cycleName: data.cycleName ?? "",
    studentId: data.studentId,
  };

  const rendered = renderCollectionNoticeTemplate(template, values, settings, { preview, knownDestinations, useConfirmedDestination });
  const { promptPayId, bankName, bankAccountNumber, bankAccountName } = rendered.channels;
  const hasBank = Boolean(bankAccountNumber);
  const qrSrc = preview ? COLLECTION_EMAIL_SAMPLE_QR : `cid:${PROMPTPAY_QR_CID}`;
  const qrAlt = preview ? messages.examplePaymentQrAlt : messages.paymentQrAlt;
  const qrBlock = showPromptPayQr
    ? `<div style="text-align:center;margin:${space.lg}px 0"><img src="${qrSrc}" alt="${escapeHtml(qrAlt)}" width="240" height="240" style="display:block;width:240px;max-width:100%;height:auto;margin:0 auto" /></div>`
    : "";
  const promptPayRecipientName = settings.promptPayRecipientName?.trim();
  const promptPayRecipient = promptPayRecipientName
    ? `<br>${escapeHtml(messages.promptPayRecipientLabel)} <strong>${escapeHtml(promptPayRecipientName)}</strong>`
    : "";
  const promptPayBlock = promptPayId
    ? `<p style="${type.small};margin:${space.lg}px 0 0">${escapeHtml(messages.payViaPromptPay)} <strong>${escapeHtml(promptPayId)}</strong>${promptPayRecipient}</p>`
    : "";
  const bankBlock = hasBank
    ? renderBankPassbook({
        bankName,
        accountNumber: bankAccountNumber,
        accountName: bankAccountName,
        logoSrc: bankLogo?.src,
        logoBackground: bankLogo?.background,
      })
    : "";
  const reminderBlock = promptPayId || hasBank
    ? `<p style="${type.small};margin:${space.sm}px 0 0;color:${theme.mutedForeground}">${escapeHtml(messages.transferReminder)}</p>`
    : "";
  const duePanel = amountPanel(messages.htmlBody, values.netAmountDue, {
    kind: "due",
    due: formatMessage(messages.dueDateLabel, { dueDate: values.dueDate }),
  });
  const amountDetails = detailRows([
    [messages.htmlBody2, formatMessage(messages.htmlBody3, { originalAmount: values.originalAmount }), "money"],
    [messages.htmlBody4, formatMessage(messages.htmlBody5, { creditApplied: breakdown.creditAppliedSatang > 0 ? `−${values.creditApplied}` : values.creditApplied }), "credit"],
    [messages.htmlBody6, formatMessage(messages.htmlBody7, { carriedDebt: values.carriedDebt }), "money"],
  ]);
  const htmlBody = `<p style="margin:0">${escapeHtml(messages.newCollectionIntro)}</p>
    ${duePanel}${amountDetails}
    <p style="margin:${space.lg}px 0 ${space.sm}px;font-weight:600">${escapeHtml(messages.adminDetails)}</p>
    <div style="${type.small};color:${theme.mutedForeground}">${textToHtml(rendered.body)}</div>
    ${qrBlock}${promptPayBlock}${bankBlock}${reminderBlock}`;

  return {
    subject: rendered.subject,
    text: rendered.text,
    html: emailLayout({
      appName: settings.appDisplayName,
      treatment: "member",
      preheader: formatMessage(messages.preheader, {
        collectionTitle: data.collectionTitle,
        netAmountDue: values.netAmountDue,
        dueDate: values.dueDate,
      }),
      eyebrow: messages.eyebrow,
      title: data.collectionTitle,
      bodyHtml: htmlBody,
      actionUrl: data.paymentUrl,
      actionLabel: messages.actionLabel,
      preview,
      headCss: hasBank ? BANK_PASSBOOK_RESPONSIVE_CSS : undefined,
    }),
  };
}

/** Manual resend uses the same template and QR rendering as the original collection notice. */
export const renderManualResendEmail = renderCollectionNoticeEmail;

/** Requirement §17.5: fixed (non-customizable) rejection notice to the member. */
export function renderPaymentRejectedEmail(data: PaymentRejectedTemplateData): RenderedEmail {
  const text = formatMessage(messages.text, { memberName: `${data.memberName}`, collectionTitle: `${data.collectionTitle}`, rejectionReason: `${data.rejectionReason}`, paymentUrl: `${data.paymentUrl}` });

  return {
    subject: formatMessage(messages.subject, { collectionTitle: `${data.collectionTitle}` }),
    text,
    html: emailLayout({ preheader: formatMessage(messages.preheader2, { collectionTitle: `${data.collectionTitle}` }), treatment: "slip", title: messages.title, bodyHtml: `<p style="margin:0 0 20px;${type.small};color:${theme.mutedForeground}">${escapeHtml(formatMessage(messages.slipItem, { collectionTitle: data.collectionTitle }))}</p><p style="margin:0">${escapeHtml(formatMessage(messages.greeting, { memberName: data.memberName }))}</p>${slipReasonPanel(messages.slipReason, data.rejectionReason)}`, actionUrl: data.paymentUrl, actionLabel: messages.actionLabel2 }),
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
    .map((p) => formatMessage(messages.openList, { collectionTitle: `${p.collectionTitle}`, netAmountDueSatang: `${formatBaht(p.netAmountDueSatang)}` }))
    .join("\n");

  const text = formatMessage(messages.text2, { memberName: `${data.memberName}`, balanceSatang: `${formatBaht(data.balanceSatang)}`, openList: `${openList}`, paymentUrl: `${data.paymentUrl}` });

  return {
    subject: formatMessage(messages.subject2, { balanceSatang: `${formatBaht(data.balanceSatang)}` }),
    text,
    html: emailLayout({ preheader: formatMessage(messages.preheader3, { balanceSatang: `${formatBaht(data.balanceSatang)}` }), treatment: "member", title: messages.title2, bodyHtml: `<p style="margin:0">${escapeHtml(formatMessage(messages.greeting, { memberName: data.memberName }))}</p>${amountPanel(messages.bodyHtml2, formatBaht(data.balanceSatang), { kind: "credit" })}<p style="margin:0 0 ${space.sm}px;font-weight:600">${escapeHtml(messages.openPaymentsHeading)}</p>${detailRows(data.openPayments.map((p) => [p.collectionTitle, formatMessage(messages.bodyHtml3, { netAmountDueSatang: formatBaht(p.netAmountDueSatang) }), "money"]), { shaded: true })}<p style="margin:${space.lg}px 0 0">${escapeHtml(messages.applyCreditNextStep)}</p>`, actionUrl: data.paymentUrl, actionLabel: messages.actionLabel3 }),
  };
}

/** Requirement §17.6: fixed (non-customizable) notice to admins when a member submits a slip. */
export function renderAdminSlipSubmittedEmail(data: AdminSlipSubmittedTemplateData): RenderedEmail {
  const text = formatMessage(messages.text3, { memberName: `${data.memberName}`, collectionTitle: `${data.collectionTitle}`, submittedPaidAmountSatang: `${formatBaht(data.submittedPaidAmountSatang)}`, reviewUrl: `${data.reviewUrl}` });

  return {
    subject: formatMessage(messages.subject3, { collectionTitle: `${data.collectionTitle}` }),
    text,
    html: emailLayout({ preheader: formatMessage(messages.preheader4, { memberName: `${data.memberName}`, collectionTitle: `${data.collectionTitle}` }), eyebrow: messages.eyebrow4, title: messages.title3, bodyHtml: `${amountPanel(messages.bodyHtml4, formatBaht(data.submittedPaidAmountSatang))}${detailRows([[messages.members, data.memberName], [messages.entry, data.collectionTitle]])}<p style="margin:${space.lg}px 0 0">${escapeHtml(messages.reviewSlipReminder)}</p>`, actionUrl: data.reviewUrl, actionLabel: messages.actionLabel4 }),
  };
}

function studentReviewUrl(path: string): string {
  for (const value of [process.env.APP_URL, process.env.AUTH_URL]) {
    if (!value) continue;
    try {
      const url = new URL(value);
      if (url.protocol === "https:" || url.protocol === "http:") {
        return new URL(path, url.origin).href;
      }
    } catch {
      // Try the next configured origin. A queue worker has no request URL to fall back to.
    }
  }
  return "";
}

export function renderStudentReviewEmail(appName: string, reason: string | null): RenderedEmail {
  const rejected = reason !== null;
  const subject = rejected ? messages.rejectedTitle : messages.approvedTitle;
  const body = rejected ? messages.rejectedBody : messages.approvedBody;
  const actionLabel = rejected ? messages.rejectedAction : messages.approvedAction;
  const actionUrl = studentReviewUrl(rejected ? "/onboarding/rejected" : "/");
  return {
    subject,
    text: [subject, body, rejected && `${messages.reviewReason}: ${reason}`, actionUrl && `${actionLabel}: ${actionUrl}`]
      .filter(Boolean).join("\n\n"),
    html: emailLayout({
      appName,
      preheader: body,
      treatment: rejected ? "slip" : "member",
      title: subject,
      bodyHtml: `<p style="margin:0">${escapeHtml(body)}</p>` +
        (rejected ? slipReasonPanel(messages.reviewReason, reason) : ""),
      actionUrl,
      actionLabel,
    }),
  };
}
