import { fileTypeFromBuffer } from "file-type";
import sharp from "sharp";
import { createReportInput, readReportJson } from "./input";
import { REPORT_SCREENSHOT_MAX_BYTES, REPORT_SCREENSHOT_MIME_TYPES } from "./screenshot-contract";
import type { z } from "zod";

// Keep parsing memory bounded even when the request lacks a Content-Length.
// Leave room for the text fields, filename and multipart separators.
const MAX_MULTIPART_BYTES = REPORT_SCREENSHOT_MAX_BYTES + 16 * 1024;
const MAX_SCREENSHOT_PIXELS = 16_777_216;
const FALLBACK_WEBP_QUALITY = 90;
type ImageError = "tooLarge" | "encodedTooLarge" | "invalid";
type ScreenshotError = "invalidNew" | "screenshotQuota" | ImageError;
type NewReportInput = { input: z.infer<typeof createReportInput>; screenshotBytes?: Buffer };
type NewReportResult = NewReportInput | { error: ScreenshotError };

export async function normalizeReportScreenshot(bytes: Buffer): Promise<Buffer | { error: ImageError }> {
  if (!bytes.length) return { error: "invalid" };
  if (bytes.length > REPORT_SCREENSHOT_MAX_BYTES) return { error: "tooLarge" };
  try {
    const detected = await fileTypeFromBuffer(bytes);
    if (!REPORT_SCREENSHOT_MIME_TYPES.some((type) => type === detected?.mime)) return { error: "invalid" };

    // Re-encode a single raster without retaining source metadata. Keep
    // lossless for text in screenshots whenever the stored file fits.
    const image = sharp(bytes, { failOn: "warning", limitInputPixels: MAX_SCREENSHOT_PIXELS }).rotate();
    const lossless = await image.clone().webp({ lossless: true }).toBuffer();
    if (lossless.length <= REPORT_SCREENSHOT_MAX_BYTES) return lossless;

    // A small JPEG can expand substantially in lossless WebP. Try once at
    // high quality without reducing resolution or relaxing either size cap.
    const fallback = await image.webp({ quality: FALLBACK_WEBP_QUALITY, smartSubsample: true }).toBuffer();
    return fallback.length <= REPORT_SCREENSHOT_MAX_BYTES ? fallback : { error: "encodedTooLarge" };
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

export async function readNewReport(
  request: Request,
  remainingScreenshotBytes = REPORT_SCREENSHOT_MAX_BYTES,
): Promise<NewReportResult> {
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
  if (remainingScreenshotBytes <= 0) return { error: "screenshotQuota" };
  const screenshotBytes = await normalizeReportScreenshot(Buffer.from(await image.arrayBuffer()));
  if (!Buffer.isBuffer(screenshotBytes)) return screenshotBytes;
  if (screenshotBytes.byteLength > remainingScreenshotBytes) return { error: "screenshotQuota" };
  return { input: input.data, screenshotBytes };
}
