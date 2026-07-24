/**
 * All money in KebNgein is stored and computed as integer satang (1 THB = 100 satang)
 * to avoid floating point rounding errors. Convert to baht only at display/QR/email boundaries.
 */

export function bahtToSatang(baht: number): number {
  if (!Number.isFinite(baht)) {
    throw new Error("Amount must be a finite number");
  }
  return Math.round(baht * 100);
}

export function satangToBaht(satang: number): number {
  return satang / 100;
}

export function isValidPositiveAmountBaht(value: unknown): value is number {
  if (typeof value !== "number" || !Number.isFinite(value)) return false;
  if (value <= 0) return false;
  const satang = bahtToSatang(value);
  return Number.isInteger(satang);
}

export function formatBaht(satang: number): string {
  const baht = satangToBaht(satang);
  return new Intl.NumberFormat("th-TH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(baht);
}

export function formatBahtWithUnit(satang: number): string {
  return `${formatBaht(satang)} บาท`;
}
