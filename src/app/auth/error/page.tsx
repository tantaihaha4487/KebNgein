import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { FadeIn } from "@/components/motion/fade-in";
import { AlertCircleIcon } from "lucide-react";
import { SAFE_ERROR_MESSAGES_TH } from "@/lib/constants";

const ERROR_MESSAGES: Record<string, string> = {
  InvalidDomain: SAFE_ERROR_MESSAGES_TH.invalidDomain,
  EmailNotVerified: "อีเมล Google ของคุณยังไม่ได้ยืนยัน กรุณายืนยันอีเมลกับ Google ก่อน",
  AccessDenied: SAFE_ERROR_MESSAGES_TH.invalidDomain,
  Configuration: "ระบบเข้าสู่ระบบขัดข้องชั่วคราว กรุณาลองใหม่ภายหลัง",
  Verification: "ลิงก์ยืนยันตัวตนหมดอายุหรือไม่ถูกต้อง กรุณาลองเข้าสู่ระบบใหม่",
  Default: "เข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่อีกครั้ง",
};

export default async function AuthErrorPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const message = (error && ERROR_MESSAGES[error]) || ERROR_MESSAGES.Default;

  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 px-4 py-12">
      <FadeIn className="w-full max-w-sm">
      <Card variant="elevated" className="w-full">
        <CardHeader className="items-center text-center">
          <span
            aria-hidden
            className="mx-auto mb-1 flex size-12 items-center justify-center rounded-full bg-destructive/[0.10] text-destructive-hover"
          >
            <AlertCircleIcon className="size-6" />
          </span>

          <CardTitle>เข้าสู่ระบบไม่สำเร็จ</CardTitle>
          <CardDescription>{message}</CardDescription>
        </CardHeader>
        <CardContent>
          <Link href="/" className={cn(buttonVariants(), "w-full")}>
            กลับไปหน้าเข้าสู่ระบบ
          </Link>
        </CardContent>
      </Card>
      </FadeIn>
    </main>
  );
}
