import type { Metadata, Viewport } from "next";
import { Noto_Sans_Thai, Plus_Jakarta_Sans, DM_Sans, Fira_Code, Manrope } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { MotionProvider } from "@/components/motion/motion-provider";
import "./globals.css";

// Thai carries ~95% of this UI, so it stays the fallback face in every stack — the browser
// resolves per-glyph, letting Latin and brand text pick up the Verdana identity without
// ever handing Thai glyphs to a font that has none.
const notoSansThai = Noto_Sans_Thai({
  variable: "--font-thai",
  subsets: ["thai", "latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

const plusJakartaSans = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  display: "swap",
});

const dmSans = DM_Sans({
  variable: "--font-dm-sans",
  subsets: ["latin"],
  weight: ["400", "500"],
  display: "swap",
});

const firaCode = Fira_Code({
  variable: "--font-fira",
  subsets: ["latin"],
  weight: ["400", "500"],
  display: "swap",
});

const manrope = Manrope({
  variable: "--font-money-manrope",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "KebNgein เก็บเงิน — ระบบเก็บเงินกลุ่มนักศึกษา",
    template: "%s | KebNgein",
  },
  description:
    "ระบบจัดการการเก็บเงินกลุ่มนักศึกษา ติดตามรายการเรียกเก็บ ตรวจสอบการชำระ และอัปโหลดหลักฐานสลิปในที่เดียว",
  robots: {
    index: false,
    follow: false,
    nocache: true,
    noarchive: true,
    nosnippet: true,
    noimageindex: true,
    googleBot: {
      index: false,
      follow: false,
      noarchive: true,
      nosnippet: true,
      noimageindex: true,
      "max-snippet": 0,
      "max-image-preview": "none",
      "max-video-preview": 0,
    },
  },
  openGraph: {
    type: "website",
    locale: "th_TH",
    siteName: "KebNgein",
    title: "KebNgein เก็บเงิน",
    description:
      "ระบบจัดการการเก็บเงินกลุ่มนักศึกษา ติดตามรายการเรียกเก็บ และอัปโหลดหลักฐานการโอนในที่เดียว",
  },
  twitter: {
    card: "summary",
    title: "KebNgein เก็บเงิน",
    description:
      "ระบบจัดการการเก็บเงินกลุ่มนักศึกษา ติดตามรายการเรียกเก็บ และอัปโหลดหลักฐานการโอนในที่เดียว",
  },
  formatDetection: {
    email: false,
    address: false,
    telephone: false,
  },
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "KebNgein",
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
      lang="th"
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
