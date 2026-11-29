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
const wrap = "overflow-wrap:anywhere;word-wrap:break-word;word-break:break-word";
const black = "#000000";

export const BANK_PASSBOOK_RESPONSIVE_CSS = `@media only screen and (max-width:480px) {
  .keb-passbook-bank,.keb-passbook-details {display:block!important;width:auto!important;height:auto!important}
  .keb-passbook-bank {border-right-width:1px!important;border-radius:10px 10px 0 0!important;box-shadow:none!important}
  .keb-passbook-details {border-top-width:0!important;border-radius:0 0 10px 10px!important;box-shadow:none!important}
}`;

function isLogoSource(src: string): boolean {
  return /^cid:bank-logo-[a-z]+$/.test(src) || /^data:image\/png;base64,[a-z\d+/]+={0,2}$/i.test(src);
}

function rgb(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

// Calculate plain hex colors before sending because email clients vary in CSS support.
function mix(base: string, tint: string, strength: number): string {
  const target = rgb(tint);
  return "#" + rgb(base).map((channel, index) =>
    Math.round(channel * (1 - strength) + target[index] * strength).toString(16).padStart(2, "0")
  ).join("");
}

function contrastWithWhite(hex: string): number {
  const [red, green, blue] = rgb(hex).map((value) => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 1.05 / (0.2126 * red + 0.7152 * green + 0.0722 * blue + 0.05);
}

function getPassbookColors(brandColor?: string) {
  if (!brandColor || !/^#[a-f\d]{6}$/i.test(brandColor)) {
    return {
      cover: "#edf2f7",
      coverText: theme.foreground,
      paper: ux.paper,
      number: theme.primary,
      line: theme.border,
      fold: "#e6e8ee",
      logo: theme.accent,
    };
  }

  const useWhiteText = contrastWithWhite(brandColor) >= 4.5;
  return {
    cover: brandColor,
    coverText: useWhiteText ? theme.primaryForeground : black,
    paper: mix(ux.paper, brandColor, 0.12),
    number: mix(brandColor, black, 0.54),
    line: mix(ux.paper, brandColor, 0.36),
    fold: mix(ux.paper, brandColor, 0.24),
    // The logo artwork is light, even for banks with a bright cover.
    logo: mix(brandColor, black, useWhiteText ? 0.15 : 0.46),
  };
}

function renderLogo(src: string | undefined, color: string): string {
  const mark = src
    ? `<img src="${escapeHtml(src)}" width="32" height="32" alt="" style="display:block;width:32px;height:32px;margin:0 auto;border:0">`
    : '<span aria-hidden="true" style="font-size:21px;line-height:1">&#9670;</span>';
  return `<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto ${space.sm}px"><tr>
    <td align="center" valign="middle" width="44" height="44" bgcolor="${color}" style="width:44px;height:44px;border-radius:8px;background-color:${color};color:${theme.primaryForeground}">${mark}</td>
  </tr></table>`;
}

/** An open passbook with live text in both leaves, including when images are blocked. */
export function renderBankPassbook({ bankName, accountNumber, accountName, logoSrc, logoBackground }: BankPassbook): string {
  const logo = logoSrc && isLogoSource(logoSrc) ? logoSrc : undefined;
  const colors = getPassbookColors(logo ? logoBackground : undefined);
  const leafBorder = `1px solid ${colors.line}`;
  return `<table ${table} data-keb-bank-passbook style="table-layout:fixed;margin:${space.lg}px 0 0;border-radius:10px;box-shadow:0 3px 0 -1px ${colors.line}">
    <tr>
      <td class="keb-passbook-bank" width="38%" align="center" valign="middle" bgcolor="${colors.cover}" style="width:38%;padding:${space.md}px ${space.sm}px;background-color:${colors.cover};border:${leafBorder};border-right-width:0;border-radius:10px 0 0 10px;box-shadow:inset -8px 0 8px -8px ${colors.number};${wrap}">
        ${renderLogo(logo, colors.logo)}
        <p style="margin:0;${type.caption};color:${colors.coverText}">${escapeHtml(messages.bankTransferHeading)}</p>
        <p style="margin:${space.xs}px 0 0;${type.brand};color:${colors.coverText}">${escapeHtml(bankName)}</p>
      </td>
      <td class="keb-passbook-details" width="62%" valign="middle" bgcolor="${colors.paper}" style="width:62%;padding:${space.md}px;background-color:${colors.paper};border:${leafBorder};border-radius:0 10px 10px 0;box-shadow:inset 4px 0 0 ${colors.fold};${wrap}">
        <p style="margin:0;${type.caption};color:${theme.mutedForeground}">${escapeHtml(messages.bankAccountNumberLabel)}</p>
        <p style="margin:${space.xs}px 0 0;${type.money};font-size:24px;line-height:1.3;font-weight:700;color:${colors.number};${wrap}">${escapeHtml(accountNumber)}</p>
        <p style="margin:${space.sm}px 0 0;padding-top:${space.sm}px;border-top:${leafBorder};${type.caption};color:${theme.mutedForeground}">${escapeHtml(messages.bankAccountNameLabel)}</p>
        <p style="margin:${space.xs}px 0 0;${type.small};font-weight:600;color:${theme.foreground};${wrap}">${escapeHtml(accountName)}</p>
      </td>
    </tr>
  </table>`;
}
