"use client";

import { memberSlipUploadFormMessages as messages } from "@/i18n/messages/th/payments/member";
import { formatMessage } from "@/i18n/format-message";


import { useContext, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, m } from "motion/react";
import { toast } from "sonner";
import {
  CheckCircle2Icon,
  ImageIcon,
  Loader2Icon,
  ScanLineIcon,
  TriangleAlertIcon,
  UploadCloudIcon,
  XIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { MoneyAmount } from "@/components/ui/money-amount";
import { PaymentSheetDone } from "@/components/member/payment-sheet";
import { parseSlipOcrText } from "@/lib/ocr/parse-slip-text";
import { bahtToSatang, isValidPositiveAmountBaht, satangToBaht } from "@/lib/validation/amount";
import { DURATION, EASE_OUT } from "@/lib/motion";
import { cn } from "@/lib/utils";
import {
  SAFE_ERROR_MESSAGES_TH,
  SLIP_MAX_SIZE_BYTES,
  SLIP_MAX_SIZE_MB,
} from "@/lib/constants";
import { isCurrentSlipFileSelection, prepareSlipFileForUpload } from "@/components/member/slip-file-preparation";

const MAX_DIMENSION = 1600;
const COMPRESSED_TARGET_MB = 1.5;
const INVALID_AMOUNT_MESSAGE = messages.iNVALIDAMOUNTMESSAGE;

// tesseract.js is dynamically imported (browser-only, heavy wasm payload) — this type-only
// alias lets us type the worker without a static import.
type TesseractModule = typeof import("tesseract.js");

type OcrFields = {
  amountSatang: number | null;
  dateTime: Date | null;
  referenceId: string | null;
  receiverText: string | null;
};

export function SlipUploadForm({
  paymentId,
  netAmountDueSatang,
  isReplacement = false,
  openPaymentCount = 1,
  onFileChange,
}: {
  paymentId: string;
  netAmountDueSatang: number;
  isReplacement?: boolean;
  /** Unpaid or rejected payments the member has; the one-slip warning only matters from two. */
  openPaymentCount?: number;
  onFileChange?: (hasFile: boolean) => void;
}) {
  const router = useRouter();
  const sheetDone = useContext(PaymentSheetDone);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const amountInputRef = useRef<HTMLInputElement>(null);
  const fileSelectionIdRef = useRef(0);
  const errorToastIdRef = useRef<string | number | undefined>(undefined);
  const [file, setFile] = useState<File | null>(null);
  const [fileSizeError, setFileSizeError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [compressing, setCompressing] = useState(false);
  const [paidAmountBaht, setPaidAmountBaht] = useState("");
  const [amountTouched, setAmountTouched] = useState(false);
  const [amountSubmitAttempted, setAmountSubmitAttempted] = useState(false);
  const [editingAmount, setEditingAmount] = useState(false);
  const amountDirtyRef = useRef(false);
  // True while the amount field holds a value read from the current slip, not one the member typed.
  const amountFromOcrRef = useRef(false);
  const doneTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [note, setNote] = useState("");
  const [ocrRawText, setOcrRawText] = useState<string | null>(null);
  const [ocrFields, setOcrFields] = useState<OcrFields | null>(null);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [ocrRunning, setOcrRunning] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [succeeded, setSucceeded] = useState(false);
  const ocrWorkerRef = useRef<Awaited<ReturnType<TesseractModule["createWorker"]>> | null>(null);
  const ocrRunIdRef = useRef(0);

  function clearErrorToast() {
    if (errorToastIdRef.current !== undefined) {
      toast.dismiss(errorToastIdRef.current);
      errorToastIdRef.current = undefined;
    }
  }

  function showErrorToast(message: string) {
    clearErrorToast();
    errorToastIdRef.current = toast.error(message);
  }

  useEffect(() => () => {
    if (doneTimerRef.current) clearTimeout(doneTimerRef.current);
  }, []);

  // Revoke the last object URL when the component goes away, not just when it's replaced.
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  // A pre-filled amount belongs to the slip it was read from; a typed one is the member's own.
  function resetPrefill() {
    setEditingAmount(false);
    if (amountFromOcrRef.current || !amountDirtyRef.current) setPaidAmountBaht("");
    amountFromOcrRef.current = false;
  }

  async function handleFileChange(selected: File | null) {
    const selectionId = ++fileSelectionIdRef.current;
    setOcrError(null);
    setOcrFields(null);
    setOcrRawText(null);
    setFileSizeError(null);
    resetPrefill();
    onFileChange?.(selected !== null);

    if (!selected) {
      setFile(null);
      setPreviewUrl(null);
      setCompressing(false);
      if (ocrRunning) await cancelOcr();
      return;
    }

    // Give the member an immediate preview while compression or its worker bundle loads.
    // The previous implementation waited for compression before creating the object URL,
    // leaving mobile users with an empty dropzone during the long 390px preparation delay.
    setFile(selected);
    setPreviewUrl(URL.createObjectURL(selected));
    setCompressing(true);
    if (ocrRunning) await cancelOcr();
    if (!isCurrentSlipFileSelection(selectionId, fileSelectionIdRef.current)) return;

    const compressed = await prepareSlipFileForUpload(
      selected,
      async (fileToCompress) => {
        const imageCompression = (await import("browser-image-compression")).default;
        return imageCompression(fileToCompress, {
          maxSizeMB: COMPRESSED_TARGET_MB,
          maxWidthOrHeight: MAX_DIMENSION,
          useWebWorker: true,
          fileType: fileToCompress.type,
        });
      },
      () => isCurrentSlipFileSelection(selectionId, fileSelectionIdRef.current)
    );
    if (!compressed) return;
    setCompressing(false);

    if (compressed.size > SLIP_MAX_SIZE_BYTES) {
      // Keep the selected image visible so the member can see which file failed.
      // A persistent inline message explains why submit stays disabled after the toast fades.
      setFile(compressed);
      const message = formatMessage(messages.message, { SLIP_MAX_SIZE_MB: `${SLIP_MAX_SIZE_MB}` });
      setFileSizeError(message);
      onFileChange?.(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
      showErrorToast(message);
      return;
    }

    setFile(compressed);
    runOcr(compressed);
  }

  // A file picked before hydration lands in the native input without firing React's
  // onChange (slow phones, first visit). Pick it up on mount instead of leaving the
  // member with a chosen file that silently does nothing.
  useEffect(() => {
    const pending = fileInputRef.current?.files?.[0];
    if (pending) void handleFileChange(pending);
    // Mount-only: later selections go through onChange.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function runOcr(target: File) {
    const runId = ++ocrRunIdRef.current;
    setOcrRunning(true);
    setOcrError(null);
    let worker: Awaited<ReturnType<TesseractModule["createWorker"]>> | null = null;
    try {
      const Tesseract = await import("tesseract.js");
      if (runId !== ocrRunIdRef.current) return;
      // tha+eng (both langs loaded together — slips mix Thai labels with Latin/digit
      // reference numbers), PSM 6 "assume a single uniform block of text" (matches a
      // slip's stacked label/value layout). OEM is LSTM_ONLY, not the combined
      // LSTM+legacy mode a desktop `tesseract --oem 3` CLI would use: tesseract.js's
      // default fetched traineddata is LSTM-only ("fast") and has no legacy-engine
      // components, so requesting the combined mode throws ("Tesseract (legacy) engine
      // requested, but components are not present") — verified against real slip images
      // during manual testing. LSTM_ONLY produces identical output with no such error.
      worker = await Tesseract.createWorker("tha+eng", Tesseract.OEM.LSTM_ONLY);
      if (runId !== ocrRunIdRef.current) {
        await worker.terminate();
        return;
      }
      ocrWorkerRef.current = worker;
      await worker.setParameters({ tessedit_pageseg_mode: Tesseract.PSM.SINGLE_BLOCK });
      const result = await worker.recognize(target);
      if (runId !== ocrRunIdRef.current) return;
      const rawText = result.data.text;
      setOcrRawText(rawText);
      const parsed = parseSlipOcrText(rawText);
      setOcrFields(parsed);
      // Pre-fill only when OCR agrees with the amount due: a misread must not become the
      // member's reported payment. Any other reading is offered as a button instead.
      if (parsed.amountSatang === netAmountDueSatang && !amountDirtyRef.current) {
        amountFromOcrRef.current = true;
        setPaidAmountBaht(String(satangToBaht(parsed.amountSatang)));
      }
    } catch {
      if (runId === ocrRunIdRef.current) setOcrError(SAFE_ERROR_MESSAGES_TH.ocrFailed);
    } finally {
      if (ocrWorkerRef.current === worker) ocrWorkerRef.current = null;
      await worker?.terminate();
      if (runId === ocrRunIdRef.current) setOcrRunning(false);
    }
  }

  async function cancelOcr() {
    ocrRunIdRef.current += 1;
    const worker = ocrWorkerRef.current;
    ocrWorkerRef.current = null;
    if (worker) await worker.terminate();
    setOcrRunning(false);
  }

  async function clearFile() {
    const selectionId = ++fileSelectionIdRef.current;
    setFile(null);
    setFileSizeError(null);
    setPreviewUrl(null);
    setCompressing(false);
    setOcrFields(null);
    setOcrRawText(null);
    setOcrError(null);
    resetPrefill();
    onFileChange?.(false);
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (ocrRunning) await cancelOcr();
    if (!isCurrentSlipFileSelection(selectionId, fileSelectionIdRef.current)) return;
  }

  async function submit() {
    if (!file) {
      showErrorToast(messages.please);
      return;
    }
    if (fileSizeError) return;
    const amount = Number.parseFloat(paidAmountBaht);
    if (!isValidPositiveAmountBaht(amount)) {
      setAmountTouched(true);
      setAmountSubmitAttempted(true);
      amountInputRef.current?.focus();
      return;
    }

    // OCR is advisory. Submit exactly what is currently in the form, even if recognition is
    // still downloading or running in the background.
    if (ocrRunning) await cancelOcr();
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
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;
      if (!res.ok || !data?.ok) {
        showErrorToast(
          data?.error ??
            (res.status === 413
              ? formatMessage(messages.message, { SLIP_MAX_SIZE_MB: `${SLIP_MAX_SIZE_MB}` })
              : messages.submit)
        );
        return;
      }
      // Hold the success state briefly before refreshing. Sending money is the moment the
      // user most needs closure — an instant re-render reads as "did that work?".
      clearErrorToast();
      setSucceeded(true);
      toast.success(messages.successToast);
      doneTimerRef.current = setTimeout(() => (sheetDone ? sheetDone() : router.refresh()), 900);
    } catch {
      showErrorToast(messages.text);
    } finally {
      setSubmitting(false);
    }
  }

  // Over/underpayment silently creates a balance ledger entry, so surface the mismatch
  // *before* submit rather than letting the user discover it on their next statement.
  const enteredBaht = Number.parseFloat(paidAmountBaht);
  const amountIsValid = isValidPositiveAmountBaht(enteredBaht);
  const amountError = !amountIsValid && (amountTouched || amountSubmitAttempted)
    ? INVALID_AMOUNT_MESSAGE
    : null;
  const mismatchSatang =
    amountIsValid
      ? bahtToSatang(enteredBaht) - netAmountDueSatang
      : 0;
  const busy = compressing || submitting || succeeded;
  const readSatang = ocrFields?.amountSatang ?? null;
  const ocrAmountSuggestionSatang =
    readSatang != null && (!amountIsValid || bahtToSatang(enteredBaht) !== readSatang) ? readSatang : null;
  const readingSettled = file !== null && !compressing && !ocrRunning && !fileSizeError;
  const amountMatched =
    readingSettled &&
    !editingAmount &&
    readSatang === netAmountDueSatang &&
    paidAmountBaht === String(satangToBaht(netAmountDueSatang));

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <Label htmlFor="slip-file">{messages.copy}{SLIP_MAX_SIZE_MB}{messages.copy2}</Label>

        {/*
          A full drop zone rather than a bare file input: it's a far larger target on both
          mouse and touch, and it states the accepted formats where the decision is made
          instead of in a footnote.
        */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            handleFileChange(e.dataTransfer.files?.[0] ?? null);
          }}
          className={cn(
            "relative flex flex-col items-center justify-center gap-2 rounded-md border-2 border-dashed px-4 py-8 text-center transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring",
            dragging ? "border-accent bg-accent/5" : "border-border bg-secondary/40",
            previewUrl && "border-solid"
          )}
        >
          <Input
            ref={fileInputRef}
            id="slip-file"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
            className="absolute inset-0 size-full cursor-pointer border-0 bg-transparent opacity-0"
            aria-describedby={openPaymentCount >= 2 ? "slip-file-hint slip-one-transfer-hint" : "slip-file-hint"}
          />
          <UploadCloudIcon
            className={cn("size-7", dragging ? "text-accent" : "text-subtle-foreground")}
            aria-hidden
          />
          <p className="text-body-sm font-medium text-foreground">{messages.copy3}</p>
          <p id="slip-file-hint" className="text-caption text-subtle-foreground">{messages.pending}{SLIP_MAX_SIZE_MB}{messages.megabytes}</p>
        </div>
      </div>
      {openPaymentCount >= 2 && (
        <p id="slip-one-transfer-hint" className="text-caption text-subtle-foreground">{messages.copy4}</p>
      )}

      <AnimatePresence mode="popLayout">
        {compressing && (
          <m.p
            key="compressing"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: DURATION.default, ease: EASE_OUT }}
            className="flex items-center gap-2 text-body-sm text-subtle-foreground"
          >
            <Loader2Icon className="size-4 animate-spin" aria-hidden />{messages.loading}</m.p>
        )}

        {previewUrl && (
          <m.div
            key="preview"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: DURATION.default, ease: EASE_OUT }}
            className="flex items-start gap-3"
          >
            <div className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={previewUrl}
                alt={messages.alt}
                className={cn(
                  "max-h-64 w-fit rounded-md border border-border object-contain",
                  // The shimmer sweep runs while OCR reads the image, so the wait is
                  // attached to the thing being worked on rather than a detached spinner.
                  ocrRunning && "shimmer"
                )}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={clearFile}
                disabled={busy}
                className="absolute top-1.5 right-1.5 bg-card/90 shadow-sm hover:bg-card"
              >
                <XIcon aria-hidden />
                <span className="sr-only">{messages.delete}</span>
              </Button>
            </div>
          </m.div>
        )}

        {ocrRunning && !amountError && (
          <m.p
            key="ocr"
            role="status"
            aria-live="polite"
            aria-atomic="true"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: DURATION.default, ease: EASE_OUT }}
            className="flex items-center gap-2 text-body-sm text-subtle-foreground"
          >
            <ScanLineIcon className="size-4 animate-pulse" aria-hidden />{messages.loading2}<Button type="button" size="xs" variant="outline" onClick={cancelOcr}>{messages.copy5}</Button>
          </m.p>
        )}

        {ocrError && !ocrRunning && !amountError && (
          <m.div
            key="ocr-error"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: DURATION.default, ease: EASE_OUT }}
          >
            <Alert variant="destructive">
              <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                <span>{ocrError}</span>
                {file && (
                  <Button type="button" size="xs" variant="outline" onClick={() => runOcr(file)}>{messages.copy6}</Button>
                )}
              </AlertDescription>
            </Alert>
          </m.div>
        )}

      </AnimatePresence>

      {fileSizeError && (
        <Alert variant="destructive">
          <AlertDescription>{fileSizeError}</AlertDescription>
        </Alert>
      )}

      {amountMatched && (
        <div className="flex flex-col items-start gap-1">
          <p role="status" className="flex w-full items-start gap-2 rounded-md bg-success/10 px-3 py-2 text-body-sm text-success-foreground">
            <CheckCircle2Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              {messages.matchedPrefix}<MoneyAmount satang={netAmountDueSatang} />{messages.matchedSuffix}
              {ocrFields?.referenceId ? formatMessage(messages.text4, { referenceId: ocrFields.referenceId }) : ""}
            </span>
          </p>
          <Button type="button" variant="link" size="sm" className="min-h-11 px-0" onClick={() => setEditingAmount(true)}>
            {messages.editAmount}
          </Button>
        </div>
      )}

      {readingSettled && !amountMatched && (
      <div className="flex flex-col gap-2">
        <Label htmlFor="paid-amount">{messages.copy7}</Label>
        <p id="paid-amount-review-hint" className="text-caption text-subtle-foreground">{messages.submit2}</p>
        <Input
          ref={amountInputRef}
          id="paid-amount"
          type="number"
          min="0.01"
          step="0.01"
          inputMode="decimal"
          value={paidAmountBaht}
          onChange={(e) => {
            amountDirtyRef.current = true;
            amountFromOcrRef.current = false;
            setAmountTouched(true);
            setEditingAmount(true);
            setPaidAmountBaht(e.target.value);
            clearErrorToast();
          }}
          onBlur={() => setAmountTouched(true)}
          aria-invalid={amountError !== null}
          aria-describedby={amountError
            ? "paid-amount-error paid-amount-hint paid-amount-review-hint"
            : "paid-amount-hint paid-amount-review-hint"}
          className="scroll-mt-32 font-money"
        />
        {amountError && (
          <p id="paid-amount-error" role="alert" className="text-caption text-destructive">
            {amountError}
          </p>
        )}
        {ocrFields && !ocrRunning && (
          <m.div
            key="ocr-result"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: DURATION.default, ease: EASE_OUT }}
          >
            <Alert role="status" aria-live="polite" aria-atomic="true">
              <ImageIcon aria-hidden />
              <AlertDescription>
                {amountError ? messages.text2 : messages.text3}
                {ocrFields.amountSatang != null ? (
                  <MoneyAmount satang={ocrFields.amountSatang} />
                ) : (
                  messages.notFound
                )}
                {ocrFields.referenceId ? formatMessage(messages.text4, { referenceId: `${ocrFields.referenceId}` }) : ""}{messages.copy8}
              </AlertDescription>
            </Alert>
          </m.div>
        )}
        <div className="flex flex-col items-start gap-2">
          {ocrAmountSuggestionSatang != null && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-11"
              onClick={() => {
                amountFromOcrRef.current = true;
                setEditingAmount(true);
                setPaidAmountBaht(String(satangToBaht(ocrAmountSuggestionSatang)));
                clearErrorToast();
              }}
            >{messages.useReadAmount}<MoneyAmount satang={ocrAmountSuggestionSatang} />
            </Button>
          )}
          <p id="paid-amount-hint" className="text-caption text-subtle-foreground">{messages.copy10}<MoneyAmount satang={netAmountDueSatang} />
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-11"
            onClick={() => {
              amountDirtyRef.current = true;
              setEditingAmount(true);
              setAmountTouched(true);
              setAmountSubmitAttempted(false);
              setPaidAmountBaht(String(satangToBaht(netAmountDueSatang)));
              clearErrorToast();
            }}
          >{messages.copy11}<MoneyAmount satang={netAmountDueSatang} />
          </Button>
        </div>
        <AnimatePresence>
          {mismatchSatang !== 0 && (
            <m.p
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: DURATION.fast, ease: EASE_OUT }}
              className="flex items-start gap-1.5 rounded-md bg-warning/[0.12] px-3 py-2 text-caption text-warning-foreground"
            >
              <TriangleAlertIcon className="mt-px size-3.5 shrink-0" aria-hidden />
              <span>
                {mismatchSatang > 0 ? (
                  <>{messages.copy12}<MoneyAmount satang={mismatchSatang} />{messages.copy13}</>
                ) : (
                  <>{messages.copy14}<MoneyAmount satang={Math.abs(mismatchSatang)} />{messages.copy15}</>
                )}
              </span>
            </m.p>
          )}
        </AnimatePresence>
      </div>
      )}

      <details>
        <summary className="flex min-h-11 cursor-pointer items-center rounded-md text-body-sm font-medium text-accent outline-none focus-visible:ring-3 focus-visible:ring-ring">
          {messages.noteSummary}
        </summary>
        <div className="flex flex-col gap-2 pt-1">
          <Label htmlFor="note">{messages.copy16}</Label>
          <Textarea id="note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
        </div>
      </details>

      <Button onClick={submit} size="lg" disabled={busy || !file || fileSizeError !== null || !amountIsValid}>
        {succeeded ? (
          <>
            <CheckCircle2Icon aria-hidden />{messages.submit3}</>
        ) : submitting ? (
          <>
            <Loader2Icon className="animate-spin" aria-hidden />{messages.loading3}</>
        ) : (
          <>
            {isReplacement ? messages.submit4 : messages.submit5}
            {amountIsValid && <MoneyAmount satang={bahtToSatang(enteredBaht)} />}
          </>
        )}
      </Button>
    </div>
  );
}
