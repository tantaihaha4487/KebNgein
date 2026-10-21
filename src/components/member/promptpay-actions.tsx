"use client";

import { useState } from "react";
import { toast } from "sonner";
import { ClipboardIcon, DownloadIcon, QrCodeIcon } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { formatBaht } from "@/lib/validation/amount";

export function PromptPayActions({
  promptPayId,
  amountSatang,
  qrDataUrl,
}: {
  promptPayId: string;
  amountSatang: number;
  qrDataUrl: string | null;
}) {
  const [announcement, setAnnouncement] = useState("");
  const amount = formatBaht(amountSatang).replaceAll(",", "");

  async function copyValue(value: string, label: string) {
    setAnnouncement("");
    try {
      await navigator.clipboard.writeText(value);
      const message = `คัดลอก${label}แล้ว`;
      setAnnouncement(message);
      toast.success(message);
    } catch {
      const message = "คัดลอกไม่สำเร็จ กรุณาคัดลอกข้อมูลด้วยตนเอง";
      setAnnouncement(message);
      toast.error(message);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="flex flex-wrap items-center gap-1.5 text-body-sm text-subtle-foreground">
        <QrCodeIcon className="size-4" aria-hidden />
        PromptPay: <span className="font-money text-foreground">{promptPayId}</span>
      </p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Button type="button" variant="outline" size="lg" className="w-full" onClick={() => copyValue(promptPayId, "เลข PromptPay")}>
          <ClipboardIcon aria-hidden />
          คัดลอกเลข PromptPay
        </Button>
        <Button type="button" variant="outline" size="lg" className="w-full" onClick={() => copyValue(amount, "จำนวนเงิน")}>
          <ClipboardIcon aria-hidden />
          คัดลอกจำนวนเงิน
        </Button>
        {qrDataUrl && (
          <a
            href={qrDataUrl}
            download="promptpay-qr.png"
            className={buttonVariants({ variant: "outline", size: "lg", className: "w-full sm:col-span-2" })}
          >
            <DownloadIcon aria-hidden />
            บันทึกรูป QR
          </a>
        )}
      </div>
      <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}
