import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  bahtToSatang,
  satangToBaht,
  isValidPositiveAmountBaht,
  formatBaht,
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
});
