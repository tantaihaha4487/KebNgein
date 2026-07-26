import { TIMEZONE, TREASURY_ENTRY_TYPES, type TreasuryEntryType } from "@/lib/constants";
import { bahtToSatang, isValidPositiveAmountBaht } from "@/lib/validation/amount";

export type TreasuryEntryInput = {
  entryType: unknown;
  title: unknown;
  amountBaht: unknown;
  occurredOn: unknown;
  note?: unknown;
};

export type ValidTreasuryEntry = {
  entryType: TreasuryEntryType;
  title: string;
  amountSatang: number;
  occurredOn: Date;
  note: string | null;
};

export type TreasuryEntryValidationResult =
  | { valid: true; value: ValidTreasuryEntry }
  | { valid: false; error: string };

function todayInBangkok(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function parseOccurredOn(input: unknown): { date: Date; calendarDate: string } | null {
  if (typeof input === "string") {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input.trim());
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    ) {
      return null;
    }
    return { date, calendarDate: input.trim() };
  }

  if (input instanceof Date && !Number.isNaN(input.getTime())) {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: TIMEZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(input);
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    const calendarDate = `${values.year}-${values.month}-${values.day}`;
    return { date: input, calendarDate };
  }

  return null;
}

export function validateTreasuryEntryInput(input: TreasuryEntryInput): TreasuryEntryValidationResult {
  if (!TREASURY_ENTRY_TYPES.includes(input.entryType as TreasuryEntryType)) {
    return { valid: false, error: "ประเภทรายการไม่ถูกต้อง" };
  }

  const title = typeof input.title === "string" ? input.title.trim() : "";
  if (!title) return { valid: false, error: "กรุณาระบุชื่อรายการ" };
  if (title.length > 200) return { valid: false, error: "ชื่อรายการต้องไม่เกิน 200 ตัวอักษร" };

  const amountBaht = Number(input.amountBaht);
  if (!isValidPositiveAmountBaht(amountBaht)) {
    return { valid: false, error: "จำนวนเงินต้องเป็นตัวเลขมากกว่า 0 และมีทศนิยมไม่เกิน 2 ตำแหน่ง" };
  }

  const parsedDate = parseOccurredOn(input.occurredOn);
  if (!parsedDate) return { valid: false, error: "วันที่รายการไม่ถูกต้อง" };
  if (parsedDate.calendarDate > todayInBangkok()) {
    return { valid: false, error: "วันที่รายการต้องไม่เกินวันนี้" };
  }

  const note = input.note == null ? "" : String(input.note);
  if (note.length > 1000) return { valid: false, error: "หมายเหตุต้องไม่เกิน 1,000 ตัวอักษร" };

  return {
    valid: true,
    value: {
      entryType: input.entryType as TreasuryEntryType,
      title,
      amountSatang: bahtToSatang(amountBaht),
      occurredOn: parsedDate.date,
      note: note.trim() || null,
    },
  };
}
