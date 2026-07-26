import { createHash } from "node:crypto";
import { fileTypeFromBuffer } from "file-type";
import {
  RECEIPT_ACCEPTED_MIME_TYPES,
  RECEIPT_MAX_SIZE_BYTES,
  SLIP_ACCEPTED_MIME_TYPES,
  SLIP_MAX_SIZE_BYTES,
  SLIP_MAX_SIZE_MB,
} from "@/lib/constants";

export type SlipFileValidationResult =
  | { valid: true; mimeType: string; fileHash: string }
  | { valid: false; error: string };

/**
 * Requirement §16.4: never trust the client's declared Content-Type/extension — sniff the
 * real file type from the actual bytes via `file-type`. Also computes the sha256 hash used
 * for duplicate detection (§16.6), so the caller doesn't hash the buffer twice.
 */
export async function validateImageUpload(
  buffer: Buffer,
  options: {
    maxBytes: number;
    maxMb: number;
    acceptedMimeTypes: readonly string[];
  }
): Promise<SlipFileValidationResult> {
  if (buffer.byteLength === 0) {
    return { valid: false, error: "ไฟล์ว่างเปล่า" };
  }
  if (buffer.byteLength > options.maxBytes) {
    return {
      valid: false,
      error: `ไฟล์มีขนาดใหญ่เกิน ${options.maxMb} MB`,
    };
  }

  const detected = await fileTypeFromBuffer(buffer);
  const mimeType = detected?.mime;
  if (!mimeType || !options.acceptedMimeTypes.includes(mimeType)) {
    return { valid: false, error: "รองรับเฉพาะไฟล์รูปภาพ JPEG, PNG, หรือ WebP เท่านั้น" };
  }

  const fileHash = createHash("sha256").update(buffer).digest("hex");
  return { valid: true, mimeType, fileHash };
}

export async function validateSlipFile(buffer: Buffer): Promise<SlipFileValidationResult> {
  return validateImageUpload(buffer, {
    maxBytes: SLIP_MAX_SIZE_BYTES,
    maxMb: SLIP_MAX_SIZE_MB,
    acceptedMimeTypes: SLIP_ACCEPTED_MIME_TYPES,
  });
}

export async function validateReceiptFile(buffer: Buffer): Promise<SlipFileValidationResult> {
  return validateImageUpload(buffer, {
    maxBytes: RECEIPT_MAX_SIZE_BYTES,
    maxMb: SLIP_MAX_SIZE_MB,
    acceptedMimeTypes: RECEIPT_ACCEPTED_MIME_TYPES,
  });
}
