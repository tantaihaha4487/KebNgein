import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { splitBalanceApplied } from "@/lib/billing/balance-breakdown";
import { computeBalanceApplication } from "@/lib/billing/apply-balance";

describe("splitBalanceApplied", () => {
  test("positive balanceApplied is credit spent, never carried debt", () => {
    assert.deepEqual(splitBalanceApplied(10000), { creditAppliedSatang: 10000, carriedDebtSatang: 0 });
  });

  test("negative balanceApplied is carried debt, reported as a positive figure", () => {
    assert.deepEqual(splitBalanceApplied(-3000), { creditAppliedSatang: 0, carriedDebtSatang: 3000 });
  });

  test("zero yields neither", () => {
    assert.deepEqual(splitBalanceApplied(0), { creditAppliedSatang: 0, carriedDebtSatang: 0 });
  });

  test("the two figures are mutually exclusive — a display can never show both", () => {
    for (const balance of [-50000, -1, 0, 1, 50000]) {
      const { creditAppliedSatang, carriedDebtSatang } = splitBalanceApplied(balance);
      assert.ok(creditAppliedSatang === 0 || carriedDebtSatang === 0);
      assert.ok(creditAppliedSatang >= 0 && carriedDebtSatang >= 0);
    }
  });

  test("credit reduces the due amount and carried debt increases it", () => {
    const withCredit = computeBalanceApplication(50000, 20000);
    const credit = splitBalanceApplied(withCredit.balanceAppliedSatang);
    assert.equal(credit.creditAppliedSatang, 20000);
    assert.equal(withCredit.netAmountDueSatang, 50000 - credit.creditAppliedSatang);

    const withDebt = computeBalanceApplication(50000, -20000);
    const debt = splitBalanceApplied(withDebt.balanceAppliedSatang);
    assert.equal(debt.carriedDebtSatang, 20000);
    assert.equal(withDebt.netAmountDueSatang, 50000 + debt.carriedDebtSatang);
  });
});
