import { fileTypeFromBuffer } from "file-type";
import sharp from "sharp";
import { createReportInput, readReportJson } from "./input";
import { REPORT_SCREENSHOT_MAX_BYTES, REPORT_SCREENSHOT_MIME_TYPES } from "./screenshot-contract";
import type { z } from "zod";

// Keep parsing memory bounded even when the request lacks a Content-Length.
// Leave room for the text fields, filename and multipart separators.
const MAX_MULTIPART_BYTES = REPORT_SCREENSHOT_MAX_BYTES + 16 * 1024;
const MAX_SCREENSHOT_PIXELS = 16_777_216;
type ScreenshotError = "invalidNew" | "tooLarge" | "invalid";
type NewReportInput = { input: z.infer<typeof createReportInput>; screenshotBytes?: Buffer };
type NewReportResult = NewReportInput | { error: ScreenshotError };

export async function normalizeReportScreenshot(bytes: Buffer): Promise<Buffer | { error: "tooLarge" | "invalid" }> {
  if (!bytes.length) return { error: "invalid" };
  if (bytes.length > REPORT_SCREENSHOT_MAX_BYTES) return { error: "tooLarge" };
  try {
    const detected = await fileTypeFromBuffer(bytes);
    if (!REPORT_SCREENSHOT_MIME_TYPES.some((type) => type === detected?.mime)) return { error: "invalid" };

    // Decode and re-encode a single raster; do not retain source metadata.
    const encoded = await sharp(bytes, { failOn: "warning", limitInputPixels: MAX_SCREENSHOT_PIXELS })
      .rotate()
      .webp({ lossless: true })
      .toBuffer();
    return encoded.length <= REPORT_SCREENSHOT_MAX_BYTES ? encoded : { error: "tooLarge" };
  } catch {
    return { error: "invalid" };
  }
}

async function readScreenshotForm(request: Request, contentType: string): Promise<FormData | { error: ScreenshotError }> {
  if (!request.body) return { error: "invalidNew" };
  const reader = request.body.getReader();
  let length = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_MULTIPART_BYTES) {
        await reader.cancel().catch(() => undefined);
        return { error: "tooLarge" };
      }
      chunks.push(value);
    }
    return await new Response(new Uint8Array(Buffer.concat(chunks)), {
      headers: { "Content-Type": contentType },
    }).formData();
  } catch {
    return { error: "invalidNew" };
  } finally {
    reader.releaseLock();
  }
}

export async function readNewReport(request: Request): Promise<NewReportResult> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!/^multipart\/form-data(?:\s*;|$)/i.test(contentType)) {
    const input = createReportInput.safeParse(await readReportJson(request));
    return input.success ? { input: input.data } : { error: "invalidNew" };
  }

  const form = await readScreenshotForm(request, contentType);
  if ("error" in form) return form;
  const fields: Record<string, string> = {};
  let image: File | undefined;
  for (const [key, value] of form.entries()) {
    if (key === "screenshot") {
      if (image || typeof value === "string") return { error: "invalid" };
      image = value;
    } else {
      if (!["category", "details", "paymentId"].includes(key) ||
          typeof value !== "string" || Object.hasOwn(fields, key)) return { error: "invalidNew" };
      fields[key] = value;
    }
  }
  const input = createReportInput.safeParse({ ...fields, paymentId: fields.paymentId || undefined });
  if (!input.success) return { error: "invalidNew" };
  if (!image) return { input: input.data };
  const screenshotBytes = await normalizeReportScreenshot(Buffer.from(await image.arrayBuffer()));
  return Buffer.isBuffer(screenshotBytes) ? { input: input.data, screenshotBytes } : screenshotBytes;
}

