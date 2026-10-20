"use client";

import Link from "next/link";
import { AlertTriangleIcon, RotateCcwIcon } from "lucide-react";
import { AdminPage } from "@/components/admin-ui/admin-page";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export default function SystemError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <AdminPage width="form" className="justify-center">
      <Alert variant="destructive">
        <AlertTriangleIcon aria-hidden />
        <div>
          <AlertTitle>โหลดหน้าระบบไม่สำเร็จ</AlertTitle>
          <AlertDescription>ลองโหลดข้อมูลอีกครั้ง หากยังพบปัญหา ให้แจ้งรหัสอ้างอิงกับผู้ดูแลระบบ</AlertDescription>
          {error.digest && <p className="mt-2 font-mono text-caption">รหัสอ้างอิง: {error.digest}</p>}
        </div>
      </Alert>
      <div className="flex flex-col gap-3 sm:flex-row">
        <Button onClick={reset}><RotateCcwIcon aria-hidden />ลองอีกครั้ง</Button>
        <Link href="/admin" className={cn(buttonVariants({ variant: "outline" }))}>กลับภาพรวมทุกรุ่น</Link>
      </div>
    </AdminPage>
  );
}
