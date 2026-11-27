import { validationAmountMessages as messages } from "@/i18n/messages/th/errors/validation";
import { formatMessage } from "@/i18n/format-message";

/**
 * All money in KebNgein is stored and computed as integer satang (1 THB = 100 satang)
 * to avoid floating point rounding errors. Convert to baht only at display/QR/email boundaries.
 */

/**
 * 1,000,000 THB. Far above any plausible student collection, and far enough inside
 * Number.MAX_SAFE_INTEGER that summing a whole ledger of them stays exact.
 */
export const MAX_AMOUNT_SATANG = 100_000_000;
export const MAX_AMOUNT_BAHT = MAX_AMOUNT_SATANG / 100;

export function bahtToSatang(baht: number): number {
  if (!Number.isFinite(baht)) {
    throw new Error("Amount must be a finite number");
  }
  const satang = Math.round(baht * 100);
  // A caller that skipped the validator must not be able to poison the ledger with a value that
  // can't be summed exactly.
  if (!Number.isSafeInteger(satang)) {
    throw new Error("Amount is too large to represent exactly in satang");
  }
  return satang;
}

export function satangToBaht(satang: number): number {
  return satang / 100;
}

/**
 * A baht figure that converts to satang without losing anything.
 *
 * The obvious spelling — `Number.isInteger(bahtToSatang(value))` — is a tautology, because
 * `bahtToSatang` rounds. It accepted everything: `10.005` silently became 1001 satang, a third of
 * a satang appearing from nowhere on a value a member never typed. And with no upper bound, a
 * crafted 1e15 baht produced satang past MAX_SAFE_INTEGER, after which every `$inc` and every
 * ledger sum is quietly wrong.
 *
 * The epsilon is load-bearing: `Number.isInteger(value * 100)` would be too strict, since
 * `10.10 * 100 === 1009.9999999999999` in IEEE-754 and two decimal places must be accepted.
 * Comparing against the rounded value with a tolerance admits real money and rejects
 * sub-satang precision.
 */
export function isValidAmountBaht(value: unknown): value is number {
  if (typeof value !== "number" || !Number.isFinite(value)) return false;
  const scaled = value * 100;
  const rounded = Math.round(scaled);
  if (Math.abs(scaled - rounded) > 1e-6) return false;
  if (!Number.isSafeInteger(rounded)) return false;
  return Math.abs(rounded) <= MAX_AMOUNT_SATANG;
}

export function isValidPositiveAmountBaht(value: unknown): value is number {
  return isValidAmountBaht(value) && value > 0;
}

export function formatBaht(satang: number): string {
  const baht = satangToBaht(satang);
  return new Intl.NumberFormat("th-TH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(baht);
}

export function formatBahtWithUnit(satang: number): string {
  return formatMessage(messages.bahtWithUnit, { value: `${satang < 0 ? "-" : ""}`, value2: `${formatBaht(Math.abs(satang))}` });
}
