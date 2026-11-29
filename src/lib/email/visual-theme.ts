/**
 * Static light-mode counterparts of globals.css and DESIGN.md: email clients do
 * not reliably keep CSS custom properties or classes. A parity test guards
 * against the web and email palettes drifting apart.
 */
export const emailTheme = {
  background: "#f8fafc",
  foreground: "#1e293b",
  card: "#ffffff",
  primary: "#1e3a8a",
  primaryForeground: "#ffffff",
  primarySoft: "#e8eefc",
  primarySoftForeground: "#1e3a8a",
  mutedForeground: "#475569",
  subtleForeground: "#5b6473",
  border: "#e2e8f0",
  accent: "#047857",
} as const;

/** Preview-approved email treatments; leave the base web-token mapping unchanged. */
export const emailUxTheme = {
  paper: "#f7f6f2",
  action: "#162b4d",
  dueBorder: "#d3dff8",
  dueDivider: "#c6d5f3",
  creditBackground: "#f0fdf4",
  creditForeground: "#166534",
  creditBorder: "#bbdfcd",
  slipBackground: "#fef3c7",
  slipForeground: "#92400e",
  slipBorder: "#fde68a",
} as const;

const thaiFallback = "'Noto Sans Thai',Tahoma,'Leelawadee UI','Thonburi',Arial,sans-serif";

export const emailFonts = {
  body: `'DM Sans',${thaiFallback}`,
  heading: `'Plus Jakarta Sans',${thaiFallback}`,
  money: `'Manrope',${thaiFallback}`,
} as const;

export const emailSpacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 } as const;

export const emailType = {
  body: `font-family:${emailFonts.body};font-size:16px;line-height:1.6`,
  small: `font-family:${emailFonts.body};font-size:14px;line-height:1.5`,
  caption: `font-family:${emailFonts.body};font-size:12px;line-height:1.4`,
  heading: `font-family:${emailFonts.heading};font-size:24px;font-weight:600;line-height:1.25`,
  brand: `font-family:${emailFonts.heading};font-size:16px;font-weight:700;line-height:1.35`,
  money: `font-family:${emailFonts.money};font-variant-numeric:tabular-nums`,
} as const;

/** Only use the configured public app origin, never a recipient or action URL. */
export function emailFontFaces(appUrl: string | undefined): string {
  if (!appUrl) return "";

  let origin: string;
  try {
    const url = new URL(appUrl);
    if (url.protocol !== "https:" || url.username || url.password) return "";
    origin = url.origin;
  } catch {
    return "";
  }

  return fontFacesAt(origin);
}

export function emailPreviewFontFaces(): string {
  return fontFacesAt("");
}

function fontFacesAt(origin: string): string {
  const faces = [
    ["DM Sans", "dm-sans", "400 500"],
    ["Plus Jakarta Sans", "plus-jakarta-sans", "500 700"],
    ["Manrope", "manrope", "400 700"],
    ["Noto Sans Thai", "noto-sans-thai", "400 700"],
  ];
  return faces.map(([family, file, weights]) =>
    `@font-face{font-family:'${family}';src:url("${origin}/fonts/${file}.woff2") format("woff2");font-style:normal;font-weight:${weights};font-display:swap}`
  ).join("\n");
}
