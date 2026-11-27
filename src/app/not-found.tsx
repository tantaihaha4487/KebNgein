import Link from "next/link";
import { CompassIcon } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export default function NotFound() {
  return (
    <main id="main-content" tabIndex={-1} className="flex flex-1 flex-col items-center justify-center gap-6 px-4 py-12 outline-none">
      <Card variant="elevated" className="w-full max-w-sm">
        <CardHeader className="items-center text-center">
          <span
            aria-hidden
            className="mx-auto mb-1 flex size-12 items-center justify-center rounded-full bg-secondary text-subtle-foreground"
          >
            <CompassIcon className="size-6" />
          </span>
          <CardTitle as="h1">ไม่พบหน้าที่ต้องการ</CardTitle>
          <CardDescription>
            หน้านี้อาจถูกลบไปแล้ว หรือคุณไม่มีสิทธิ์เข้าถึง
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Link href="/" className={cn(buttonVariants({ size: "lg" }), "w-full")}>
            กลับหน้าหลัก
          </Link>
        </CardContent>
      </Card>
    </main>
  );
}
