import { TIMEZONE } from "@/lib/constants";

const THAI_MONTHS = [
  "ม.ค.",
  "ก.พ.",
  "มี.ค.",
  "เม.ย.",
  "พ.ค.",
  "มิ.ย.",
  "ก.ค.",
  "ส.ค.",
  "ก.ย.",
  "ต.ค.",
  "พ.ย.",
  "ธ.ค.",
] as const;

export function formatThaiMonth(month: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return month;

  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  if (!Number.isInteger(year) || monthIndex < 0 || monthIndex > 11) return month;

  const buddhistYear = String((year + 543) % 100).padStart(2, "0");
  return THAI_MONTHS[monthIndex] + " " + buddhistYear;
}

const bangkokDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Accepts "YYYY-MM-DD" or a full ISO timestamp (read as its Asia/Bangkok calendar day). */
export function formatThaiDay(date: string): string {
  if (/^\d{4}-\d{2}-\d{2}T/.test(date)) {
    const parsed = new Date(date);
    if (!Number.isNaN(parsed.getTime())) date = bangkokDay.format(parsed);
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return date;

  const day = Number(match[3]);
  const monthIndex = Number(match[2]) - 1;
  if (
    !Number.isInteger(day) ||
    day < 1 ||
    day > 31 ||
    monthIndex < 0 ||
    monthIndex > 11
  ) {
    return date;
  }

  return day + " " + THAI_MONTHS[monthIndex];
}

export function formatBahtTick(satang: number): string {
  if (!Number.isFinite(satang)) return "฿0";

  const baht = Math.abs(satang) / 100;
  const prefix = satang < 0 ? "-฿" : "฿";
  if (baht === 0) return "฿0";

  const compact = (value: number) =>
    new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(
      Math.round(value * 10) / 10,
    );

  if (baht >= 1_000_000) return prefix + compact(baht / 1_000_000) + "m";
  if (baht >= 1_000) return prefix + compact(baht / 1_000) + "k";
  return prefix + Math.round(baht).toLocaleString("en-US");
}

