import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  bahtToSatang,
  satangToBaht,
  isValidAmountBaht,
  isValidPositiveAmountBaht,
  formatBaht,
  formatBahtWithUnit,
} from "@/lib/validation/amount";

describe("satang/baht amount handling", () => {
  test("converts whole baht to satang", () => {
    assert.equal(bahtToSatang(100), 10000);
  });

  test("converts satang (decimal) baht amounts without float drift", () => {
    assert.equal(bahtToSatang(19.5), 1950);
    assert.equal(bahtToSatang(0.01), 1);
    assert.equal(bahtToSatang(33.33), 3333);
  });

  test("round-trips baht -> satang -> baht", () => {
    assert.equal(satangToBaht(bahtToSatang(45.75)), 45.75);
  });

  test("rejects zero and negative amounts", () => {
    assert.equal(isValidPositiveAmountBaht(0), false);
    assert.equal(isValidPositiveAmountBaht(-10), false);
  });

  test("accepts positive decimal amounts", () => {
    assert.equal(isValidPositiveAmountBaht(50.5), true);
  });

  test("rejects non-numeric input", () => {
    assert.equal(isValidPositiveAmountBaht("100" as unknown as number), false);
    assert.equal(isValidPositiveAmountBaht(NaN), false);
  });

  test("formats satang as Thai baht string with 2 decimals", () => {
    assert.equal(formatBaht(150050), "1,500.50");
  });

  test("formats signed amounts with a prefix Baht sign", () => {
    assert.equal(formatBahtWithUnit(25050), "฿250.50");
    assert.equal(formatBahtWithUnit(-25050), "-฿250.50");
  });
});

/*
  isValidPositiveAmountBaht used to be `Number.isInteger(bahtToSatang(value))`, which is a
  tautology because bahtToSatang rounds — every finite positive number passed. 10.005 was silently
  accepted as 1001 satang, and with no upper bound a crafted value produced satang past
  MAX_SAFE_INTEGER, after which ledger sums stop being exact.
*/
describe("amount validation precision and bounds", () => {
  test("rejects sub-satang precision", () => {
    assert.equal(isValidPositiveAmountBaht(10.005), false);
    assert.equal(isValidPositiveAmountBaht(0.001), false);
    assert.equal(isValidPositiveAmountBaht(1.2345), false);
  });

  // 10.10 * 100 === 1009.9999999999999 in IEEE-754 — real money that a strict integer check
  // on the scaled value would wrongly reject.
  test("accepts genuine two-decimal amounts despite float representation", () => {
    assert.equal(isValidPositiveAmountBaht(10.1), true);
    assert.equal(isValidPositiveAmountBaht(0.01), true);
    assert.equal(isValidPositiveAmountBaht(1234.56), true);
  });

  test("rejects amounts too large to stay exact in satang", () => {
    assert.equal(isValidPositiveAmountBaht(1e15), false);
    assert.equal(isValidPositiveAmountBaht(1_000_000.01), false);
    assert.equal(isValidPositiveAmountBaht(1_000_000), true);
  });

  test("rejects non-numbers, zero and negatives", () => {
    for (const bad of [0, -1, NaN, Infinity, "10", null, undefined, {}]) {
      assert.equal(isValidPositiveAmountBaht(bad), false, `${String(bad)} must be rejected`);
    }
  });

  // Admin balance adjustments are the one signed money input.
  test("the signed variant accepts negatives but keeps every other rule", () => {
    assert.equal(isValidAmountBaht(-50), true);
    assert.equal(isValidAmountBaht(-10.005), false);
    assert.equal(isValidAmountBaht(-1e15), false);
    assert.equal(isValidAmountBaht(0), true);
  });

  test("bahtToSatang throws rather than returning an inexact value", () => {
    assert.throws(() => bahtToSatang(1e15), /too large/);
  });
});
