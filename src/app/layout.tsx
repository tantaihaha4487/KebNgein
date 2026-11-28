import { locale, productMessages } from "@/i18n/messages/th/common/product";

import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { Toaster } from "@/components/ui/sonner";
import { MotionProvider } from "@/components/motion/motion-provider";
import "./globals.css";

// Thai carries ~95% of this UI, so it stays the fallback face in every stack — the browser
// resolves per-glyph, letting Latin and brand text pick up the Verdana identity without
// ever handing Thai glyphs to a font that has none.
// Bundle the font files so production builds do not depend on Google Fonts responses.
const notoSansThai = localFont({
  src: "../../public/fonts/noto-sans-thai.woff2",
  variable: "--font-thai",
  weight: "400 700",
  display: "swap",
});

const plusJakartaSans = localFont({
  src: "../../public/fonts/plus-jakarta-sans.woff2",
  variable: "--font-jakarta",
  weight: "500 700",
  display: "swap",
});

const dmSans = localFont({
  src: "../../public/fonts/dm-sans.woff2",
  variable: "--font-dm-sans",
  weight: "400 500",
  display: "swap",
});

const firaCode = localFont({
  src: "../../public/fonts/fira-code.woff2",
  variable: "--font-fira",
  weight: "400 500",
  display: "swap",
});

const manrope = localFont({
  src: "../../public/fonts/manrope.woff2",
  variable: "--font-money-manrope",
  weight: "400 700",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: productMessages.name,
    template: `%s | ${productMessages.shortName}`,
  },
  description: productMessages.description,
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: productMessages.shortName,
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0F172A",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang={locale}
      className={`${notoSansThai.variable} ${plusJakartaSans.variable} ${dmSans.variable} ${firaCode.variable} ${manrope.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-background text-foreground">
        <MotionProvider>
          {children}
          <Toaster richColors position="top-center" />
        </MotionProvider>
      </body>
    </html>
  );
}
