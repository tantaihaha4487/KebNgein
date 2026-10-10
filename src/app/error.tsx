"use client";

import { useEffect } from "react";
import { AlertCircleIcon, RotateCcwIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/**
 * Whole-app error boundary.
 *
 * Deliberately does not surface `error.message` — it can carry database or internal detail,
 * and a Thai-speaking student can do nothing with an English stack trace anyway. The digest
 * is shown instead so a user can quote it to an admin, which is the only actionable thing
 * about a server error from their side.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 px-4 py-12">
      <Card variant="elevated" className="w-full max-w-sm">
        <CardHeader className="items-center text-center">
          <span
            aria-hidden
            className="mx-auto mb-1 flex size-12 items-center justify-center rounded-full bg-destructive/[0.10] text-destructive-hover"
          >
            <AlertCircleIcon className="size-6" />
          </span>
          <CardTitle as="h1">เกิดข้อผิดพลาด</CardTitle>
          <CardDescription>
            ระบบทำงานผิดพลาดชั่วคราว กรุณาลองใหม่อีกครั้ง
            หากยังไม่ได้กรุณาแจ้งแอดมิน
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <Button onClick={reset} size="lg" className="w-full">
            <RotateCcwIcon aria-hidden />
            ลองใหม่อีกครั้ง
          </Button>
          {error.digest && (
            <p className="text-center text-caption text-subtle-foreground">
              รหัสอ้างอิง: <span className="font-money">{error.digest}</span>
            </p>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
