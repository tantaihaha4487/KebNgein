import { bahtToSatang } from "@/lib/validation/amount";

export type ParsedSlipFields = {
  amountSatang: number | null;
  dateTime: Date | null;
  referenceId: string | null;
  receiverText: string | null;
};

const THAI_MONTHS: Record<string, number> = {
  "ม.ค.": 1,
  มกราคม: 1,
  "ก.พ.": 2,
  กุมภาพันธ์: 2,
  "มี.ค.": 3,
  มีนาคม: 3,
  "เม.ย.": 4,
  เมษายน: 4,
  "พ.ค.": 5,
  พฤษภาคม: 5,
  "มิ.ย.": 6,
  มิถุนายน: 6,
  "ก.ค.": 7,
  กรกฎาคม: 7,
  "ส.ค.": 8,
  สิงหาคม: 8,
  "ก.ย.": 9,
  กันยายน: 9,
  "ต.ค.": 10,
  ตุลาคม: 10,
  "พ.ย.": 11,
  พฤศจิกายน: 11,
  "ธ.ค.": 12,
  ธันวาคม: 12,
};

/** Converts a possibly-2-or-4-digit Buddhist/Gregorian year found on a slip into a Gregorian year. */
function normalizeYear(rawYear: number): number {
  if (rawYear < 100) return 2500 + rawYear - 543; // 2-digit Thai slips are almost always Buddhist era.
  if (rawYear > 2400) return rawYear - 543; // 4-digit Buddhist era.
  return rawYear; // Already Gregorian.
}

/** Builds a UTC instant representing the given Asia/Bangkok (UTC+7) wall-clock time. */
function bangkokDate(year: number, month: number, day: number, hour = 0, minute = 0, second = 0): Date | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const utcMs = Date.UTC(year, month - 1, day, hour, minute, second) - 7 * 60 * 60 * 1000;
  const date = new Date(utcMs);
  return Number.isNaN(date.getTime()) ? null : date;
}

function extractAmountSatang(text: string): number | null {
  const labeled = text.match(/(?:จำนวนเงิน|จำนวน|amount)[:\s]*([\d,]+\.\d{1,2})/i);
  const suffixed = text.match(/([\d,]+\.\d{1,2})\s*(?:บาท|thb|baht)/i);
  const match = labeled ?? suffixed;
  if (!match) return null;

  const baht = Number.parseFloat(match[1].replace(/,/g, ""));
  if (!Number.isFinite(baht) || baht <= 0) return null;
  return bahtToSatang(baht);
}

function extractDateTime(text: string): Date | null {
  const timePattern = /(\d{1,2}):(\d{2})(?::(\d{2}))?/;
  const timeMatch = text.match(timePattern);
  const hour = timeMatch ? Number.parseInt(timeMatch[1], 10) : 0;
  const minute = timeMatch ? Number.parseInt(timeMatch[2], 10) : 0;
  const second = timeMatch?.[3] ? Number.parseInt(timeMatch[3], 10) : 0;

  const thaiMonthNames = Object.keys(THAI_MONTHS)
    .sort((a, b) => b.length - a.length)
    .map((m) => m.replace(/[.]/g, "\\."))
    .join("|");
  const namedMonthPattern = new RegExp(`(\\d{1,2})\\s*(${thaiMonthNames})\\s*(\\d{2,4})`);
  const namedMatch = text.match(namedMonthPattern);
  if (namedMatch) {
    const day = Number.parseInt(namedMatch[1], 10);
    const month = THAI_MONTHS[namedMatch[2]];
    const year = normalizeYear(Number.parseInt(namedMatch[3], 10));
    const date = bangkokDate(year, month, day, hour, minute, second);
    if (date) return date;
  }

  const numericPattern = /(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})/;
  const numericMatch = text.match(numericPattern);
  if (numericMatch) {
    const day = Number.parseInt(numericMatch[1], 10);
    const month = Number.parseInt(numericMatch[2], 10);
    const year = normalizeYear(Number.parseInt(numericMatch[3], 10));
    const date = bangkokDate(year, month, day, hour, minute, second);
    if (date) return date;
  }

  return null;
}

function extractReferenceId(text: string): string | null {
  const match = text.match(
    /(?:เลขที่รายการ|รหัสอ้างอิง|เลขอ้างอิง|ref(?:erence)?(?:\s*(?:no\.?|id|number))?|txn\s*id|transaction\s*id)[:\s]*([A-Za-z0-9\-]{6,})/i
  );
  return match ? match[1] : null;
}

function extractReceiverText(text: string): string | null {
  const match = text.match(/(?:ไปยัง|ผู้รับโอน|ผู้รับ|to|receiver)[:\s]+([^\n\r]+)/i);
  return match ? match[1].trim() || null : null;
}

/**
 * Requirement §16.5: best-effort extraction of amount/date/reference/receiver from raw
 * tesseract.js OCR text off a Thai bank transfer slip. This is advisory only — never used
 * for authorization or totals, only to pre-fill fields the member and admin can review/correct.
 */
export function parseSlipOcrText(rawText: string): ParsedSlipFields {
  return {
    amountSatang: extractAmountSatang(rawText),
    dateTime: extractDateTime(rawText),
    referenceId: extractReferenceId(rawText),
    receiverText: extractReceiverText(rawText),
  };
}
