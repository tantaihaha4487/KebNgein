import { emailHtmlLayoutMessages as messages } from "@/i18n/messages/th/email/email";
import { locale, productMessages } from "@/i18n/messages/th/common/product";

/** Email-safe counterparts of DESIGN.md tokens: inline CSS survives mail-client stripping. */
const theme = { background: "#F8FAFC", card: "#FFFFFF", navy: "#0F172A", muted: "#475569", subtle: "#64748B", border: "#E2E8F0", sage: "#059669" };

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export function textToHtml(text: string): string {
  return escapeHtml(text).replace(/\r?\n/g, "<br>\n");
}

export function detailRows(rows: [string, string][]): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows.map(([label, value]) => `<tr><td style="padding:8px 0;border-bottom:1px solid ${theme.border};color:${theme.muted};vertical-align:top">${escapeHtml(label)}</td><td align="right" style="padding:8px 0 8px 16px;border-bottom:1px solid ${theme.border};font-variant-numeric:tabular-nums;vertical-align:top">${escapeHtml(value)}</td></tr>`).join("")}</table>`;
}

export function amountPanel(label: string, amount: string): string {
  return `<div style="padding:24px;background:${theme.navy};color:${theme.card};border-radius:8px;margin:24px 0"><p style="margin:0 0 8px;font-size:14px;color:#CBD5E1">${escapeHtml(label)}</p><p style="margin:0;font-family:Manrope,'Noto Sans Thai',Tahoma,Arial,sans-serif;font-size:40px;font-weight:700;line-height:1.3;font-variant-numeric:tabular-nums">${escapeHtml(amount)} <span style="font-size:16px;font-weight:400">${escapeHtml(messages.baht)}</span></p></div>`;
}

function actionLink(url: string, label: string): string {
  // Escaping alone does not prevent javascript: or data: links.
  try {
    const parsed = new URL(url);
    if (!["https:", "http:"].includes(parsed.protocol)) return "";
  } catch { return ""; }
  const safeUrl = escapeHtml(url);
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0;width:100%"><tr><td align="center" bgcolor="${theme.navy}" style="border-radius:8px;mso-padding-alt:16px 24px"><a href="${safeUrl}" style="display:block;padding:16px 24px;color:${theme.card};font-weight:600;text-decoration:none;line-height:24px">${escapeHtml(label)} &rarr;</a></td></tr></table><p style="font-size:12px;color:${theme.subtle};margin:0;line-height:1.6">${escapeHtml(messages.actionLinkFallback)}<br><a href="${safeUrl}" style="color:${theme.sage};text-decoration:underline;overflow-wrap:anywhere;word-break:break-all">${safeUrl}</a><br>${escapeHtml(messages.signInForDetails)}</p>`;
}

export function emailLayout(options: { appName?: string; preheader: string; eyebrow: string; title: string; bodyHtml: string; actionUrl: string; actionLabel: string }): string {
  const appName = escapeHtml(options.appName ?? productMessages.shortName);
  return `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><title>${escapeHtml(options.title)}</title></head><body style="margin:0;padding:0;background:${theme.background};color:${theme.navy};font-family:'DM Sans','Noto Sans Thai',Tahoma,Arial,sans-serif;font-size:16px;line-height:1.6"><div style="display:none;max-height:0;overflow:hidden;mso-hide:all">${escapeHtml(options.preheader)}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${theme.background}"><tr><td align="center" style="padding:32px 16px"><!--[if mso]><table role="presentation" width="600"><tr><td><![endif]--><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px"><tr><td style="padding:0 0 24px;font-size:20px;font-weight:700">${appName}<span style="font-size:14px;font-weight:400;color:${theme.subtle}"> / ${escapeHtml(productMessages.thaiName)}</span></td></tr><tr><td bgcolor="${theme.card}" style="padding:24px;border:1px solid ${theme.border};border-top:4px solid ${theme.navy};border-radius:8px;overflow-wrap:anywhere;word-break:break-word"><p style="font-size:12px;color:${theme.subtle};margin:0 0 8px">${escapeHtml(options.eyebrow)}</p><h1 style="font-family:'Plus Jakarta Sans','Noto Sans Thai',Tahoma,Arial,sans-serif;font-size:24px;font-weight:600;line-height:1.5;margin:0 0 24px">${escapeHtml(options.title)}</h1>${options.bodyHtml}${actionLink(options.actionUrl, options.actionLabel)}</td></tr><tr><td style="padding:24px 8px;font-size:12px;color:${theme.subtle};text-align:center">${appName} · ${escapeHtml(messages.automatedNotice)}</td></tr></table><!--[if mso]></td></tr></table><![endif]--></td></tr></table></body></html>`;
}
