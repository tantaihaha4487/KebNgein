import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  computeBalanceApplication,
  computeCreditApplication,
  computeReviewBalanceDelta,
} from "@/lib/billing/apply-balance";

describe("computeCreditApplication", () => {
  test("credit exactly covers the remaining due", () => {
    assert.deepEqual(computeCreditApplication(15000, 15000), {
      creditAppliedSatang: 15000,
      newNetAmountDueSatang: 0,
      fullyCovered: true,
    });
  });

  test("credit exceeds the due: capped at the due, leftover stays on the balance", () => {
    assert.deepEqual(computeCreditApplication(15000, 20000), {
      creditAppliedSatang: 15000,
      newNetAmountDueSatang: 0,
      fullyCovered: true,
    });
  });

  test("credit partially covers the due: remainder still payable by slip", () => {
    assert.deepEqual(computeCreditApplication(15000, 4000), {
      creditAppliedSatang: 4000,
      newNetAmountDueSatang: 11000,
      fullyCovered: false,
    });
  });

  test("zero balance applies nothing", () => {
    assert.deepEqual(computeCreditApplication(15000, 0), {
      creditAppliedSatang: 0,
      newNetAmountDueSatang: 15000,
      fullyCovered: false,
    });
  });

  test("debt is never consumed by a member action: negative balance applies nothing", () => {
    assert.deepEqual(computeCreditApplication(15000, -8000), {
      creditAppliedSatang: 0,
      newNetAmountDueSatang: 15000,
      fullyCovered: false,
    });
  });

  test("an already-covered payment consumes no further credit", () => {
    assert.deepEqual(computeCreditApplication(0, 20000), {
      creditAppliedSatang: 0,
      newNetAmountDueSatang: 0,
      fullyCovered: true,
    });
  });
});

describe("computeBalanceApplication", () => {
  test("no existing balance: due is unchanged", () => {
    const result = computeBalanceApplication(10000, 0);
    assert.deepEqual(result, {
      originalAmountSatang: 10000,
      balanceAppliedSatang: 0,
      netAmountDueSatang: 10000,
    });
  });

  test("credit fully covers the due amount exactly", () => {
    const result = computeBalanceApplication(10000, 10000);
    assert.deepEqual(result, {
      originalAmountSatang: 10000,
      balanceAppliedSatang: 10000,
      netAmountDueSatang: 0,
    });
  });

  test("credit exceeds due amount: capped, leftover implied by caller's delta", () => {
    const result = computeBalanceApplication(10000, 25000);
    assert.deepEqual(result, {
      originalAmountSatang: 10000,
      balanceAppliedSatang: 10000,
      netAmountDueSatang: 0,
    });
  });

  test("credit partially covers the due amount", () => {
    const result = computeBalanceApplication(10000, 4000);
    assert.deepEqual(result, {
      originalAmountSatang: 10000,
      balanceAppliedSatang: 4000,
      netAmountDueSatang: 6000,
    });
  });

  test("debt increases the due amount by the full debt", () => {
    const result = computeBalanceApplication(10000, -3000);
    assert.deepEqual(result, {
      originalAmountSatang: 10000,
      balanceAppliedSatang: -3000,
      netAmountDueSatang: 13000,
    });
  });

  test("balanceAppliedSatang sign convention: ledger delta is always its negation", () => {
    const credit = computeBalanceApplication(10000, 4000);
    assert.equal(-credit.balanceAppliedSatang, -4000); // credit consumed -> balance decreases

    const debt = computeBalanceApplication(10000, -3000);
    assert.equal(-debt.balanceAppliedSatang, 3000); // debt cleared -> balance increases back to 0
  });
});

describe("computeReviewBalanceDelta", () => {
  test("exact match: no ledger entry needed", () => {
    const result = computeReviewBalanceDelta(10000, 10000);
    assert.deepEqual(result, { sourceType: null, amountDeltaSatang: 0 });
  });

  test("overpayment: positive delta credited to balance", () => {
    const result = computeReviewBalanceDelta(10000, 12000);
    assert.deepEqual(result, { sourceType: "overpayment", amountDeltaSatang: 2000 });
  });

  test("underpayment: negative delta debited from balance", () => {
    const result = computeReviewBalanceDelta(10000, 7000);
    assert.deepEqual(result, { sourceType: "underpayment", amountDeltaSatang: -3000 });
  });
});
