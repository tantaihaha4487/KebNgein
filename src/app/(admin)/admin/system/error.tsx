"use client";

import { AlertTriangleIcon, RotateCcwIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

export default function SystemError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-6 px-4 py-12">
    <Alert variant="destructive"><AlertTriangleIcon aria-hidden /><div><AlertTitle>โหลดหน้าระบบไม่สำเร็จ</AlertTitle><AlertDescription>ลองโหลดข้อมูลอีกครั้ง หากยังพบปัญหา ให้แจ้งรหัสอ้างอิงกับผู้ดูแลระบบ</AlertDescription>{error.digest && <p className="mt-2 font-mono text-caption">รหัสอ้างอิง: {error.digest}</p>}</div></Alert>
    <div className="flex flex-col items-start gap-3"><Button onClick={reset}><RotateCcwIcon aria-hidden />ลองอีกครั้ง</Button></div>
  </main>;
}
