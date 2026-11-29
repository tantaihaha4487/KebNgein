import { emailHtmlLayoutMessages as messages } from "@/i18n/messages/th/email/email";
import { locale, productMessages } from "@/i18n/messages/th/common/product";
import { emailFontFaces, emailFonts, emailPreviewFontFaces, emailSpacing as space, emailTheme as theme, emailType as type, emailUxTheme as ux } from "@/lib/email/visual-theme";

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

type DetailRow = [label: string, value: string, style?: "money" | "credit"];

export function detailRows(rows: DetailRow[], options?: { shaded?: boolean }): string {
  const rowStyles = `border-bottom:1px solid ${theme.border};vertical-align:top;${wrap};${type.small}`;
  const background = options?.shaded ? `;background-color:${theme.background}` : "";
  const horizontal = options?.shaded ? 10 : 0;
  const content = rows.map(([label, value, style]) => {
    const valueFont = style ? `;${type.money}` : "";
    return `<tr>
      <td width="42%" style="padding:${space.sm}px ${horizontal}px;${rowStyles};color:${theme.mutedForeground}${background}">${escapeHtml(label)}</td>
      <td width="58%" align="right" style="padding:${space.sm}px ${horizontal}px ${space.sm}px ${space.md}px;${rowStyles};color:${style === "credit" ? ux.creditForeground : theme.foreground}${background}${valueFont}">${escapeHtml(value)}</td>
    </tr>`;
  }).join("");
  return `<table ${centeredTable} style="table-layout:fixed">${content}</table>`;
}

type AmountTreatment = { kind: "due"; due: string } | { kind: "credit" };

export function amountPanel(label: string, amount: string, treatment?: AmountTreatment): string {
  const credit = treatment?.kind === "credit";
  const background = credit ? ux.creditBackground : theme.primarySoft;
  const foreground = credit ? ux.creditForeground : theme.primarySoftForeground;
  const border = credit
    ? `border:1px solid ${ux.creditBorder};border-left:4px solid ${foreground};`
    : treatment ? `border:1px solid ${ux.dueBorder};border-top:3px solid ${foreground};` : "";
  const caption = treatment?.kind === "due"
    ? `<p style="margin:${space.sm}px 0 0;padding-top:${space.sm}px;border-top:1px solid ${ux.dueDivider};${type.small};color:${foreground};font-weight:600">${escapeHtml(treatment.due)}</p>` : "";
  const labelStyle = treatment ? `color:${foreground};font-weight:700` : `color:${theme.mutedForeground}`;
  return `<table ${centeredTable} style="margin:${space.lg}px 0"><tr>
    <td bgcolor="${background}" style="background-color:${background};padding:${space.md}px ${treatment ? 18 : space.lg}px;border-radius:${radius}px;${border}${wrap}">
      <p style="margin:0 0 ${space.xs}px;${type.small};${labelStyle}">${escapeHtml(label)}</p>
      <p style="margin:0;color:${foreground};${type.money};font-size:40px;font-weight:700;line-height:1.15">${escapeHtml(amount)} <span style="font-family:${emailFonts.heading};font-size:16px;font-weight:500">${escapeHtml(messages.baht)}</span></p>
      ${caption}
    </td>
  </tr></table>`;
}

export function slipReasonPanel(label: string, reason: string): string {
  return `<table ${centeredTable} style="margin:${space.lg}px 0 0"><tr>
    <td bgcolor="${ux.slipBackground}" style="background-color:${ux.slipBackground};border:1px solid ${ux.slipBorder};border-left:4px solid ${ux.slipForeground};border-radius:${radius}px;padding:14px ${space.md}px;color:${ux.slipForeground};${wrap}">
      <p style="margin:0 0 ${space.xs}px;${type.small};font-weight:700">${escapeHtml(label)}</p>
      <p style="margin:0;${type.body}">${textToHtml(reason)}</p>
    </td>
  </tr></table>`;
}

function actionLink(url: string, label: string, color: string, topMargin: number, preview: boolean): string {
  // Escaping alone does not prevent javascript: or data: links.
  try {
    const parsed = new URL(url);
    if (!["https:", "http:"].includes(parsed.protocol)) return "";
  } catch { return ""; }

  const safeUrl = escapeHtml(url);
  const destination = preview ? "" : ` href="${safeUrl}"`;
  return `<table ${centeredTable} style="margin:${topMargin}px 0 ${space.md}px"><tr>
    <td align="center" bgcolor="${color}" style="background-color:${color};border-radius:${radius}px;mso-padding-alt:12px 16px">
      <a${destination} style="display:block;padding:12px ${space.md}px;color:${theme.primaryForeground};font-family:${emailFonts.heading};font-size:16px;font-weight:600;text-decoration:none;line-height:24px;${wrap}">${escapeHtml(label)} &rarr;</a>
    </td>
  </tr></table>
  <p style="margin:0;${type.caption};color:${theme.subtleForeground}">${escapeHtml(messages.actionLinkFallback)}<br>
    <a${destination} style="color:${theme.accent};text-decoration:underline;overflow-wrap:anywhere;word-wrap:break-word;word-break:break-all">${safeUrl}</a><br>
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

/** Templates escape their markup and supply only static CSS through headCss. */
export function emailLayout(options: { appName?: string; preheader: string; eyebrow?: string; title: string; bodyHtml: string; actionUrl: string; actionLabel: string; treatment?: "member" | "slip"; preview?: boolean; headCss?: string }): string {
  const appName = escapeHtml(options.appName ?? productMessages.shortName);
  const title = escapeHtml(options.title);
  const paper = options.treatment ? ux.paper : theme.background;
  const padding = options.treatment ? 20 : space.lg;
  const cardRadius = options.treatment ? 16 : radius;
  const titleMargin = options.treatment === "slip" ? 10 : space.lg;
  const eyebrow = options.eyebrow
    ? `<p style="margin:0 0 ${space.sm}px;${type.caption};font-weight:500;color:${theme.subtleForeground}">${escapeHtml(options.eyebrow)}</p>` : "";
  const fontFaces = options.preview ? emailPreviewFontFaces() : emailFontFaces(process.env.APP_URL);
  // Outlook desktop ignores this block and uses the inline platform fallback stack.
  const fonts = fontFaces ? `<!--[if !mso]><!--><style>${fontFaces}</style><!--<![endif]-->` : "";
  const responsiveStyles = options.headCss ? `<style>${options.headCss}</style>` : "";

  return `<!doctype html><html lang="${locale}">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light">
    <title>${title}</title>
    ${fonts}
    ${responsiveStyles}
  </head>
  <body style="margin:0;padding:0;background-color:${paper};color:${theme.foreground};${type.body}">
    <div style="display:none;max-height:0;max-width:0;overflow:hidden;mso-hide:all">${escapeHtml(options.preheader)}</div>
    <table ${centeredTable} bgcolor="${paper}"><tr>
      <td align="center" style="padding:${space.xl}px ${space.md}px">
        <!--[if mso]><table role="presentation" width="${maxWidth}" cellpadding="0" cellspacing="0"><tr><td><![endif]-->
        <table ${centeredTable} style="max-width:${maxWidth}px;table-layout:fixed">
          <tr><td style="padding:0 0 ${space.md}px;text-align:left">${brandLockup(appName)}</td></tr>
          <tr><td bgcolor="${theme.card}" style="background-color:${theme.card};padding:${padding}px;border:1px solid ${theme.border};border-radius:${cardRadius}px;text-align:left;${wrap};color:${theme.foreground};${type.body}">
            ${eyebrow}
            <h1 style="margin:0 0 ${titleMargin}px;${type.heading}">${title}</h1>
            ${options.bodyHtml}
            ${actionLink(options.actionUrl, options.actionLabel, options.treatment ? ux.action : theme.primary, options.treatment === "slip" ? 12 : space.lg, options.preview === true)}
          </td></tr>
          <tr><td style="padding:${space.lg}px ${space.sm}px;${type.caption};color:${theme.subtleForeground};text-align:center;${wrap}">${appName} · ${escapeHtml(messages.automatedNotice)}</td></tr>
        </table>
        <!--[if mso]></td></tr></table><![endif]-->
      </td>
    </tr></table>
  </body>
</html>`;
}
