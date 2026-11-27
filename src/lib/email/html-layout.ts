import { emailHtmlLayoutMessages as messages } from "@/i18n/messages/th/email/email";
import { locale, productMessages } from "@/i18n/messages/th/common/product";
import { emailFontFaces, emailFonts, emailSpacing as space, emailTheme as theme, emailType as type } from "@/lib/email/visual-theme";

const radius = 8;
const maxWidth = 600;
const centeredTable = 'role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"';
const wrap = "overflow-wrap:anywhere;word-wrap:break-word;word-break:break-word";

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export function textToHtml(text: string): string {
  return escapeHtml(text).replace(/\r?\n/g, "<br>\n");
}

type DetailRow = [label: string, value: string, style?: "money"];

export function detailRows(rows: DetailRow[]): string {
  const rowStyles = `border-bottom:1px solid ${theme.border};vertical-align:top;${wrap};${type.small}`;
  const content = rows.map(([label, value, style]) => {
    const valueFont = style === "money" ? `;${type.money}` : "";
    return `<tr>
      <td width="42%" style="padding:${space.sm}px 0;${rowStyles};color:${theme.mutedForeground}">${escapeHtml(label)}</td>
      <td width="58%" align="right" style="padding:${space.sm}px 0 ${space.sm}px ${space.md}px;${rowStyles};color:${theme.foreground}${valueFont}">${escapeHtml(value)}</td>
    </tr>`;
  }).join("");
  return `<table ${centeredTable} style="table-layout:fixed">${content}</table>`;
}

export function amountPanel(label: string, amount: string): string {
  return `<table ${centeredTable} style="margin:${space.lg}px 0"><tr>
    <td bgcolor="${theme.primarySoft}" style="background-color:${theme.primarySoft};padding:${space.md}px ${space.lg}px;border-radius:${radius}px;${wrap}">
      <p style="margin:0 0 ${space.xs}px;${type.small};color:${theme.mutedForeground}">${escapeHtml(label)}</p>
      <p style="margin:0;color:${theme.primarySoftForeground};${type.money};font-size:40px;font-weight:700;line-height:1.15">${escapeHtml(amount)} <span style="font-family:${emailFonts.heading};font-size:16px;font-weight:500">${escapeHtml(messages.baht)}</span></p>
    </td>
  </tr></table>`;
}

function actionLink(url: string, label: string): string {
  // Escaping alone does not prevent javascript: or data: links.
  try {
    const parsed = new URL(url);
    if (!["https:", "http:"].includes(parsed.protocol)) return "";
  } catch { return ""; }

  const safeUrl = escapeHtml(url);
  return `<table ${centeredTable} style="margin:${space.lg}px 0 ${space.md}px"><tr>
    <td align="center" bgcolor="${theme.primary}" style="background-color:${theme.primary};border-radius:${radius}px;mso-padding-alt:12px 16px">
      <a href="${safeUrl}" style="display:block;padding:12px ${space.md}px;color:${theme.primaryForeground};font-family:${emailFonts.heading};font-size:16px;font-weight:600;text-decoration:none;line-height:24px;${wrap}">${escapeHtml(label)} &rarr;</a>
    </td>
  </tr></table>
  <p style="margin:0;${type.caption};color:${theme.subtleForeground}">${escapeHtml(messages.actionLinkFallback)}<br>
    <a href="${safeUrl}" style="color:${theme.accent};text-decoration:underline;overflow-wrap:anywhere;word-wrap:break-word;word-break:break-all">${safeUrl}</a><br>
    ${escapeHtml(messages.signInForDetails)}
  </p>`;
}

function brandLockup(appName: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
    <td aria-hidden="true" align="center" valign="middle" width="36" height="36" bgcolor="${theme.primary}" style="width:36px;height:36px;background-color:${theme.primary};color:${theme.primaryForeground};border-radius:${radius}px;${type.brand}">${escapeHtml(productMessages.brandMark)}</td>
    <td valign="middle" style="padding-left:${space.sm}px;${wrap}">
      <span style="${type.brand};color:${theme.foreground}">${appName}</span>
      <span style="${type.small};color:${theme.subtleForeground}"> / ${escapeHtml(productMessages.thaiName)}</span>
    </td>
  </tr></table>`;
}

/** Only bodyHtml is pre-rendered markup; each template escapes interpolated text. */
export function emailLayout(options: { appName?: string; preheader: string; eyebrow: string; title: string; bodyHtml: string; actionUrl: string; actionLabel: string }): string {
  const appName = escapeHtml(options.appName ?? productMessages.shortName);
  const title = escapeHtml(options.title);
  const fontFaces = emailFontFaces(process.env.APP_URL);
  // Outlook desktop ignores this block and uses the inline platform fallback stack.
  const fonts = fontFaces ? `<!--[if !mso]><!--><style>${fontFaces}</style><!--<![endif]-->` : "";

  return `<!doctype html><html lang="${locale}">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light">
    <title>${title}</title>
    ${fonts}
  </head>
  <body style="margin:0;padding:0;background-color:${theme.background};color:${theme.foreground};${type.body}">
    <div style="display:none;max-height:0;max-width:0;overflow:hidden;mso-hide:all">${escapeHtml(options.preheader)}</div>
    <table ${centeredTable} bgcolor="${theme.background}"><tr>
      <td align="center" style="padding:${space.xl}px ${space.md}px">
        <!--[if mso]><table role="presentation" width="${maxWidth}" cellpadding="0" cellspacing="0"><tr><td><![endif]-->
        <table ${centeredTable} style="max-width:${maxWidth}px;table-layout:fixed">
          <tr><td style="padding:0 0 ${space.md}px;text-align:left">${brandLockup(appName)}</td></tr>
          <tr><td bgcolor="${theme.card}" style="background-color:${theme.card};padding:${space.lg}px;border:1px solid ${theme.border};border-radius:${radius}px;text-align:left;${wrap};color:${theme.foreground};${type.body}">
            <p style="margin:0 0 ${space.sm}px;${type.caption};font-weight:500;color:${theme.subtleForeground}">${escapeHtml(options.eyebrow)}</p>
            <h1 style="margin:0 0 ${space.lg}px;${type.heading}">${title}</h1>
            ${options.bodyHtml}
            ${actionLink(options.actionUrl, options.actionLabel)}
          </td></tr>
          <tr><td style="padding:${space.lg}px ${space.sm}px;${type.caption};color:${theme.subtleForeground};text-align:center;${wrap}">${appName} · ${escapeHtml(messages.automatedNotice)}</td></tr>
        </table>
        <!--[if mso]></td></tr></table><![endif]-->
      </td>
    </tr></table>
  </body>
</html>`;
}
