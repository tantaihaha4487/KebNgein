"use client";

import { adminAdminCohortErrorMessages as messages } from "@/i18n/messages/th/admin/app";


import Link from "next/link";
import { AlertTriangleIcon, RotateCcwIcon } from "lucide-react";
import { AdminPage } from "@/components/admin-ui/admin-page";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export default function CohortError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <AdminPage width="form" className="justify-center">
      <Alert variant="destructive">
        <AlertTriangleIcon aria-hidden />
        <div>
          <AlertTitle>{messages.copy}</AlertTitle>
          <AlertDescription>{messages.copy2}</AlertDescription>
          {error.digest && <p className="mt-2 font-mono text-caption">{messages.copy3}{error.digest}</p>}
        </div>
      </Alert>
      <div className="flex flex-col gap-3 sm:flex-row">
        <Button onClick={reset}><RotateCcwIcon aria-hidden />{messages.copy4}</Button>
        <Link href="/admin" className={cn(buttonVariants({ variant: "outline" }))}>{messages.copy5}</Link>
      </div>
    </AdminPage>
  );
}
