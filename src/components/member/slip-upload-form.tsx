"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { parseSlipOcrText } from "@/lib/ocr/parse-slip-text";
import { satangToBaht } from "@/lib/validation/amount";
import { SAFE_ERROR_MESSAGES_TH } from "@/lib/constants";

const MAX_DIMENSION = 1600;
const COMPRESSED_TARGET_MB = 1.5;

type OcrFields = {
  amountSatang: number | null;
  dateTime: Date | null;
  referenceId: string | null;
  receiverText: string | null;
};

export function SlipUploadForm({ paymentId, netAmountDueSatang }: { paymentId: string; netAmountDueSatang: number }) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [paidAmountBaht, setPaidAmountBaht] = useState(String(satangToBaht(netAmountDueSatang)));
  const [note, setNote] = useState("");
  const [ocrRawText, setOcrRawText] = useState<string | null>(null);
  const [ocrFields, setOcrFields] = useState<OcrFields | null>(null);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [ocrRunning, setOcrRunning] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function handleFileChange(selected: File | null) {
    setOcrError(null);
    setOcrFields(null);
    setOcrRawText(null);
    if (previewUrl) URL.revokeObjectURL(previewUrl);

    if (!selected) {
      setFile(null);
      setPreviewUrl(null);
      return;
    }

    let compressed = selected;
    try {
      const imageCompression = (await import("browser-image-compression")).default;
      compressed = await imageCompression(selected, {
        maxSizeMB: COMPRESSED_TARGET_MB,
        maxWidthOrHeight: MAX_DIMENSION,
        useWebWorker: true,
        fileType: selected.type,
      });
    } catch {
      // Compression is best-effort — fall back to the original file if it fails.
      compressed = selected;
    }

    setFile(compressed);
    setPreviewUrl(URL.createObjectURL(compressed));
    runOcr(compressed);
  }

  async function runOcr(target: File) {
    setOcrRunning(true);
    setOcrError(null);
    try {
      const Tesseract = await import("tesseract.js");
      const result = await Tesseract.recognize(target, "eng+tha");
      const rawText = result.data.text;
      setOcrRawText(rawText);
      const parsed = parseSlipOcrText(rawText);
      setOcrFields(parsed);
      if (parsed.amountSatang != null) {
        setPaidAmountBaht(String(satangToBaht(parsed.amountSatang)));
      }
    } catch {
      setOcrError(SAFE_ERROR_MESSAGES_TH.ocrFailed);
    } finally {
      setOcrRunning(false);
    }
  }

  async function submit() {
    if (!file) {
      toast.error("กรุณาแนบไฟล์สลิป");
      return;
    }
    const amount = Number.parseFloat(paidAmountBaht);
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error("กรุณากรอกยอดที่จ่ายให้ถูกต้อง");
      return;
    }

    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.set("file", file);
      formData.set("paidAmountBaht", String(amount));
      if (note.trim() !== "") formData.set("note", note.trim());
      if (ocrRawText) formData.set("ocrRawText", ocrRawText);
      if (ocrFields?.amountSatang != null) {
        formData.set("ocrAmountBaht", String(satangToBaht(ocrFields.amountSatang)));
      }
      if (ocrFields?.dateTime) formData.set("ocrDateTime", ocrFields.dateTime.toISOString());
      if (ocrFields?.referenceId) formData.set("ocrReferenceId", ocrFields.referenceId);
      if (ocrFields?.receiverText) formData.set("ocrReceiverText", ocrFields.receiverText);

      const res = await fetch(`/api/member/payments/${paymentId}/slip`, {
        method: "POST",
        body: formData,
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        toast.error(data.error ?? "ส่งสลิปไม่สำเร็จ");
        return;
      }
      toast.success("ส่งสลิปเรียบร้อย รอแอดมินตรวจสอบ");
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="slip-file">ไฟล์สลิป (JPEG, PNG, WebP ไม่เกิน 5 MB)</Label>
        <Input
          id="slip-file"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
        />
      </div>

      {previewUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={previewUrl} alt="ตัวอย่างสลิป" className="max-h-64 w-fit rounded-md border object-contain" />
      )}

      {ocrRunning && <p className="text-sm text-muted-foreground">กำลังอ่านข้อมูลจากสลิป...</p>}
      {ocrError && (
        <Alert variant="destructive">
          <AlertDescription>{ocrError}</AlertDescription>
        </Alert>
      )}
      {ocrFields && !ocrRunning && (
        <Alert>
          <AlertDescription>
            อ่านข้อมูลจากสลิปได้: {ocrFields.amountSatang != null ? `${satangToBaht(ocrFields.amountSatang)} บาท` : "ไม่พบยอดเงิน"}
            {ocrFields.referenceId ? ` · เลขที่รายการ ${ocrFields.referenceId}` : ""} — กรุณาตรวจสอบยอดที่จ่ายด้านล่างอีกครั้ง
          </AlertDescription>
        </Alert>
      )}

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="paid-amount">ยอดที่จ่ายจริง (บาท)</Label>
        <Input
          id="paid-amount"
          type="number"
          min="0"
          step="0.01"
          value={paidAmountBaht}
          onChange={(e) => setPaidAmountBaht(e.target.value)}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="note">หมายเหตุ (ถ้ามี)</Label>
        <Textarea id="note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
      </div>

      <Button onClick={submit} disabled={submitting || !file}>
        {submitting ? "กำลังส่ง..." : "ส่งสลิป"}
      </Button>
    </div>
  );
}
