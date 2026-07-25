export type ReviewBalanceDelta = {
  sourceType: "overpayment" | "underpayment" | null;
  amountDeltaSatang: number;
};

/**
 * Requirement §17.4: on payment approval, compare the admin-confirmed actual paid amount
 * against the payment's net amount due and derive the balance ledger delta. Overpaying adds
 * credit (positive delta); underpaying adds debt (negative delta); exact match needs no
 * ledger entry at all (sourceType null, delta 0) — the caller should skip writeLedgerEntry
 * in that case rather than write a no-op row.
 */
export function computeReviewBalanceDelta(netAmountDueSatang: number, paidAmountSatang: number): ReviewBalanceDelta {
  const amountDeltaSatang = paidAmountSatang - netAmountDueSatang;
  if (amountDeltaSatang === 0) return { sourceType: null, amountDeltaSatang: 0 };
  return {
    sourceType: amountDeltaSatang > 0 ? "overpayment" : "underpayment",
    amountDeltaSatang,
  };
}

export type CreditApplication = {
  creditAppliedSatang: number;
  newNetAmountDueSatang: number;
  fullyCovered: boolean;
};

/**
 * Requirement §18.6: a member choosing, on the web, to spend their existing credit on an
 * already-open payment. Distinct from `computeBalanceApplication` below, which runs once at
 * payment *creation* — by the time that has run, credit is always exhausted against the new
 * bill, so credit only becomes spendable again when it arrives later (an approved overpayment
 * or an admin adjustment) while a payment is still open.
 *
 * Only positive balance is ever consumed here: a member action must never be able to move
 * debt around. A negative balance yields a zero application rather than an error, so callers
 * can treat "nothing to apply" uniformly.
 */
export function computeCreditApplication(
  netAmountDueSatang: number,
  currentBalanceSatang: number
): CreditApplication {
  const usableCreditSatang = Math.max(currentBalanceSatang, 0);
  const creditAppliedSatang = Math.min(usableCreditSatang, Math.max(netAmountDueSatang, 0));
  const newNetAmountDueSatang = netAmountDueSatang - creditAppliedSatang;

  return {
    creditAppliedSatang,
    newNetAmountDueSatang,
    fullyCovered: newNetAmountDueSatang <= 0,
  };
}

export type BalanceApplication = {
  originalAmountSatang: number;
  balanceAppliedSatang: number;
  netAmountDueSatang: number;
};

/**
 * Requirement §18.3: apply a member's existing balance to a newly created
 * payment. Positive balance (credit) reduces the due amount, capped at the
 * original amount — any leftover credit stays on the member's balance for
 * future collections rather than being wasted here. Negative balance (debt)
 * is applied in full, increasing this payment's due amount and clearing the
 * member's balance to zero (their obligation now lives in the higher due
 * amount instead of a separate debt figure).
 *
 * `balanceAppliedSatang` follows the same sign as the balance it consumed
 * (positive = credit used, negative = debt cleared) — the caller's ledger
 * delta is always `-balanceAppliedSatang`.
 */
export function computeBalanceApplication(
  originalAmountSatang: number,
  currentBalanceSatang: number
): BalanceApplication {
  let balanceAppliedSatang = 0;
  if (currentBalanceSatang > 0) {
    balanceAppliedSatang = Math.min(currentBalanceSatang, originalAmountSatang);
  } else if (currentBalanceSatang < 0) {
    balanceAppliedSatang = currentBalanceSatang;
  }

  const netAmountDueSatang = originalAmountSatang - balanceAppliedSatang;

  return { originalAmountSatang, balanceAppliedSatang, netAmountDueSatang };
}
