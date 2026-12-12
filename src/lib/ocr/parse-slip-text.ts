import { bahtToSatang } from "@/lib/validation/amount";

export type ParsedSlipFields = {
  amountSatang: number | null;
  dateTime: Date | null;
  referenceId: string | null;
  receiverText: string | null;
};

const THAI_MONTHS: Record<string, number> = {
  "ม.ค.": 1,
  มค: 1,
  มกราคม: 1,
  "ก.พ.": 2,
  กพ: 2,
  กุมภาพันธ์: 2,
  "มี.ค.": 3,
  มีค: 3,
  มีนาคม: 3,
  "เม.ย.": 4,
  เมย: 4,
  เมษายน: 4,
  "พ.ค.": 5,
  พค: 5,
  พฤษภาคม: 5,
  "มิ.ย.": 6,
  มิย: 6,
  มิถุนายน: 6,
  "ก.ค.": 7,
  กค: 7,
  กรกฎาคม: 7,
  "ส.ค.": 8,
  สค: 8,
  สิงหาคม: 8,
  "ก.ย.": 9,
  กย: 9,
  กันยายน: 9,
  "ต.ค.": 10,
  ตค: 10,
  ตุลาคม: 10,
  "พ.ย.": 11,
  พย: 11,
  พฤศจิกายน: 11,
  "ธ.ค.": 12,
  ธค: 12,
  ธันวาคม: 12,
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

/**
 * Thai keywords are matched as plain substrings — Thai has no inter-word spaces, so a word
 * boundary is meaningless and a substring hit is the intended behaviour.
 */
const RECEIVER_KEYWORDS = [
  "ไปยัง",
  "ถึง",
  "เข้าบัญชี",
  "ผู้รับเงิน",
  "ผู้รับ",
  "โอนไปที่",
  "ชื่อบัญชี",
  "รับเงิน",
  "รับโอน",
];

/**
 * Latin keywords need a real word boundary, unlike the Thai ones above. `"To"` tested with
 * `includes()` matches inside `"Total"`, so a slip line like `Total 1,500.00 THB` was accepted
 * as the receiver line and the actual `ไปยัง <name>` line below it was never reached — the
 * extracted "receiver" came out as `500.00 THB`.
 */
const LATIN_RECEIVER_KEYWORDS = [/\bTo\b/i, /\bReceiver\b/i, /\bRecipient\b/i];

/**
 * The receiver keyword text this line carries, or null. Returns the matched substring rather
 * than the pattern, so the caller can strip exactly what matched. Thai wins over Latin.
 */
function matchReceiverKeyword(line: string): string | null {
  const thai = RECEIVER_KEYWORDS.find((kw) => line.includes(kw));
  if (thai) return thai;
  for (const re of LATIN_RECEIVER_KEYWORDS) {
    const found = line.match(re);
    if (found) return found[0];
  }
  return null;
}

// Ordered longest-first so a more specific title (e.g. นางสาว) isn't shadowed by a shorter
// one that happens to be a prefix of it (นาง) when scanning — though since the whole line
// is cleaned rather than cut at the title, order has no functional effect; kept for clarity.
const TITLE_PREFIXES = ["นางสาว", "น.ส.", "นาย", "นาง", "Mr.", "Ms.", "Mrs.", "บริษัท", "บมจ.", "บจก."];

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

/**
 * A slip amount, with or without thousands separators.
 *
 * The grouped alternative comes first and requires at least one `,###` group, so a plain run of
 * digits can only be matched by the second alternative — which takes all of them. Written the
 * naive way (`\d{1,3}(?:,\d{3})*`), the `*` lets the group count drop to zero while `\d{1,3}`
 * has already consumed three digits and has no reason to backtrack, so `1500.00` matched as
 * `150` and a 1,500-baht slip was read as 150 baht.
 *
 * `(?<![\d.,])` / `(?![\d,])` stop a match from starting or stopping mid-number, which is what
 * kept the suffixed fallback broken even once the alternation was fixed: without them
 * `10000.00 บาท` still matched the trailing `000.00`.
 */
const AMOUNT_PATTERN = String.raw`(?<![\d.,])(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?![\d,])`;

/**
 * What may follow a label. Stricter than AMOUNT_PATTERN because the search skips arbitrary text:
 * a bare integer there is usually the date or reference number (when the real amount was
 * unreadable), so it needs two decimals or the currency word.
 */
const LABELED_AMOUNT_PATTERN = String.raw`(?<![\d.,])((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{2}|(?=\s*(?:บาท|thb|baht))))(?![\d,])`;

function extractAmountSatang(text: string): number | null {
  // Primary: a label, then non-greedily skip any OCR garbage between the label and the
  // number (a single logical field routinely gets split across OCR lines). Includes both
  // Unicode spellings of "จำนวนเงิน" — Thai has two ways to encode the sara am vowel and
  // both appear in the wild depending on font rendering.
  const labeled = text.match(
    new RegExp(`(?:จํานวนเงิน|จำนวนเงิน|ยอดเงิน|ยอดรวม|จำนวน|amount)[:\\s]*[\\s\\S]*?${LABELED_AMOUNT_PATTERN}`, "i")
  );
  // Fallback: if the label itself got OCR-mangled beyond recognition, a number immediately
  // followed by the currency word is much more reliable than fuzzy-matching the label.
  const suffixed = text.match(new RegExp(`${AMOUNT_PATTERN}\\s*(?:บาท|thb|baht)`, "i"));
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
  // Primary: an exhaustive month-name whitelist (dotted/dotless Thai abbreviations, full
  // Thai names, English abbreviations/full names) with whitespace around it. Precise and
  // low-noise when OCR reads the month cleanly. Case-insensitive so "Jan"/"jan"/"JAN" all
  // match; the lookup below normalizes case before indexing THAI_MONTHS.
  const namedMonthPattern = new RegExp(`(\\d{1,2})\\s*(${thaiMonthNames})\\s*(\\d{2,4})`, "i");
  const namedMatch = text.match(namedMonthPattern);
  if (namedMatch) {
    const day = Number.parseInt(namedMatch[1], 10);
    const month = THAI_MONTHS[namedMatch[2]] ?? THAI_MONTHS[namedMatch[2].toLowerCase()];
    if (month) {
      const year = normalizeYear(Number.parseInt(namedMatch[3], 10));
      const date = bangkokDate(year, month, day, hour, minute, second);
      if (date) return date;
    }
  }

  // Fallback: plain numeric dd/mm/yy(yy) — no month name to misread at all.
  const numericPattern = /(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})/;
  const numericMatch = text.match(numericPattern);
  if (numericMatch) {
    const day = Number.parseInt(numericMatch[1], 10);
    const month = Number.parseInt(numericMatch[2], 10);
    const year = normalizeYear(Number.parseInt(numericMatch[3], 10));
    const date = bangkokDate(year, month, day, hour, minute, second);
    if (date) return date;
  }

  // Note: the reference implementation this was ported from has a further fallback that
  // accepts *any* short `letters "." letters "."?` token between a day and a year as a
  // garbled month abbreviation (mandatory literal dot to avoid matching label text like
  // "จำนวนเงิน" as a fake month — an earlier dot-optional version did exactly that and
  // fabricated dates). That fallback exists there to preserve a garbled-but-readable
  // display string for a human. It's intentionally not ported here: this field is a typed
  // `Date`, not a display string, and a garbled month token can't be resolved to a real
  // month number — there's nothing to construct a Date from. Returning null in that case
  // (below) is the correct behavior per the same doc: "a wrong date is worse than a
  // missing one."
  return null;
}

function extractReferenceId(text: string): string | null {
  const labeled = text.match(
    /(?:เลขที่รายการ|เลขทีรายการ|รหัสอ้างอิง|เลขอ้างอิง|ref(?:erence)?(?:\s*(?:no\.?|id|number))?|transaction\s*[i1l]d|transaction|txn\s*id)[:\s]*([A-Za-z0-9-]{6,})/i
  );
  if (labeled) return labeled[1];

  // Fallback: the label itself got OCR-mangled beyond recognition (e.g. "อ้างอิง" misread
  // as "อ้างฮิง") but the reference token itself survived intact. Scan for any 15-30 char
  // alphanumeric run containing both a letter and a digit, ignoring labels entirely. This
  // deliberately does not match masked account numbers like "XXX-X-XX539-5" — the dashes
  // split them into short standalone tokens under \b...\b, none reaching the 15-char
  // minimum — so it's safe to run unconditionally rather than only for specific banks.
  const tokens = text.match(/\b[A-Za-z0-9]{15,30}\b/g) ?? [];
  for (const token of tokens) {
    if (/[A-Za-z]/.test(token) && /\d/.test(token)) return token;
  }
  return null;
}

/**
 * Strips bank-app icon/glyph OCR noise (e.g. "0) ธนโชติ พรมทอง", "© ww ณัฐพงศ์ พ.") from a
 * name candidate. Explicitly whitelists the Thai Unicode block (U+0E00-U+0E7F) alongside
 * `\w` — plain `\w` does not match Thai combining vowel/tone marks (Unicode category Mn),
 * so a naive `[^\w.]` strip mangles Thai names by dropping their combining marks.
 */
function cleanName(text: string): string {
  const cleaned = text.replace(/[^\w.฀-๿]+/g, " ");
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  // Leading 1-3 char alphanumeric fragments are never real name components — they're
  // icon/glyph noise. Real title abbreviations like "Mr." survive because the trailing
  // dot is part of the token and keeps it from matching this alnum-only pattern.
  while (tokens.length > 0 && /^[A-Za-z0-9]{1,3}$/.test(tokens[0])) {
    tokens.shift();
  }
  return tokens.join(" ").trim();
}

function extractReceiverText(text: string): string | null {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .slice(0, 20);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const keyword = matchReceiverKeyword(line);
    if (!keyword) continue;

    const stripped = line.replace(keyword, "").replace(/^[:\s]+/, "").trim();
    // If the label came out alone on its own OCR line, the name is on the next line.
    const candidate = stripped !== "" ? stripped : lines[i + 1];
    if (candidate) {
      const cleaned = cleanName(candidate);
      if (cleaned) return cleaned;
    }
  }

  // Fallback: no receiver keyword fired anywhere (e.g. bill-payment/service-confirmation
  // slips that don't use standard P2P transfer wording). Scan for a title-prefixed name
  // instead, requiring the title to appear near the start of the line so it isn't matched
  // deep inside unrelated sentence text.
  for (const line of lines) {
    const hasTitle = TITLE_PREFIXES.some((title) => {
      const idx = line.indexOf(title);
      return idx >= 0 && idx < 10;
    });
    if (hasTitle) {
      const cleaned = cleanName(line);
      if (cleaned) return cleaned;
    }
  }

  return null;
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
