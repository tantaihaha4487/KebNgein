import { emailRenderNotificationMessages as messages } from "@/i18n/messages/th/email/email";
import { escapeHtml } from "@/lib/email/html-layout";
import { emailSpacing as space, emailTheme as theme, emailType as type, emailUxTheme as ux } from "@/lib/email/visual-theme";

type BankPassbook = {
  bankName: string;
  accountNumber: string;
  accountName: string;
  logoSrc?: string;
  logoBackground?: string;
};

const table = 'role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"';
const leafBorder = `1px solid ${ux.creditBorder}`;
const coverPaper = "#e6eee3";
const wrap = "overflow-wrap:anywhere;word-wrap:break-word;word-break:break-word";

export const BANK_PASSBOOK_RESPONSIVE_CSS = `@media only screen and (max-width:480px) {
  .keb-passbook-bank,.keb-passbook-details {display:block!important;width:auto!important;height:auto!important}
  .keb-passbook-bank {border-right:${leafBorder}!important;border-radius:10px 10px 0 0!important;box-shadow:none!important}
  .keb-passbook-details {border-top:0!important;border-left:${leafBorder}!important;border-radius:0 0 10px 10px!important;box-shadow:none!important}
}`;

function isLogoSource(src: string): boolean {
  return /^cid:bank-logo-[a-z]+$/.test(src) || /^data:image\/png;base64,[a-z\d+/]+={0,2}$/i.test(src);
}

function renderLogo(src?: string, background?: string): string {
  const validSource = src && isLogoSource(src);
  const color = validSource && background && /^#[a-f\d]{6}$/i.test(background) ? background : theme.accent;
  const mark = validSource
    ? `<img src="${escapeHtml(src)}" width="32" height="32" alt="" style="display:block;width:32px;height:32px;margin:0 auto;border:0">`
    : '<span aria-hidden="true" style="font-size:21px;line-height:1">&#9670;</span>';
  return `<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto ${space.sm}px"><tr>
    <td align="center" valign="middle" width="44" height="44" bgcolor="${color}" style="width:44px;height:44px;border-radius:8px;background-color:${color};color:${theme.primaryForeground}">${mark}</td>
  </tr></table>`;
}

/** An open passbook with live text in both leaves, including when images are blocked. */
export function renderBankPassbook({ bankName, accountNumber, accountName, logoSrc, logoBackground }: BankPassbook): string {
  return `<table ${table} data-keb-bank-passbook style="table-layout:fixed;margin:${space.lg}px 0 0;border-radius:10px;box-shadow:0 3px 0 -1px ${ux.creditBorder}">
    <tr>
      <td class="keb-passbook-bank" width="38%" align="center" valign="middle" bgcolor="${coverPaper}" style="width:38%;padding:${space.md}px ${space.sm}px;background-color:${coverPaper};border:${leafBorder};border-right:0;border-radius:10px 0 0 10px;box-shadow:inset -8px 0 8px -8px #7b9985;${wrap}">
        ${renderLogo(logoSrc, logoBackground)}
        <p style="margin:0;${type.caption};color:${theme.mutedForeground}">${escapeHtml(messages.bankTransferHeading)}</p>
        <p style="margin:${space.xs}px 0 0;${type.brand};color:${theme.foreground}">${escapeHtml(bankName)}</p>
      </td>
      <td class="keb-passbook-details" width="62%" valign="middle" bgcolor="${ux.paper}" style="width:62%;padding:${space.md}px;background-color:${ux.paper};border:${leafBorder};border-radius:0 10px 10px 0;box-shadow:inset 4px 0 0 #e8e8dd;${wrap}">
        <p style="margin:0;${type.caption};color:${theme.mutedForeground}">${escapeHtml(messages.bankAccountNumberLabel)}</p>
        <p style="margin:${space.xs}px 0 0;${type.money};font-size:24px;line-height:1.3;font-weight:700;color:${ux.creditForeground};${wrap}">${escapeHtml(accountNumber)}</p>
        <p style="margin:${space.sm}px 0 0;padding-top:${space.sm}px;border-top:${leafBorder};${type.caption};color:${theme.mutedForeground}">${escapeHtml(messages.bankAccountNameLabel)}</p>
        <p style="margin:${space.xs}px 0 0;${type.small};font-weight:600;color:${theme.foreground};${wrap}">${escapeHtml(accountName)}</p>
      </td>
    </tr>
  </table>`;
}
