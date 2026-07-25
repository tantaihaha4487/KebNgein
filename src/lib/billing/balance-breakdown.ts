export type BalanceBreakdown = {
  /** Credit that was consumed to reduce this payment (always >= 0). */
  creditAppliedSatang: number;
  /** Previous unpaid debt folded into this payment, increasing it (always >= 0). */
  carriedDebtSatang: number;
};

/**
 * `Payment.balanceAppliedSatang` is a single signed number that means two opposite
 * things (positive = credit spent, negative = debt carried forward). That packing is
 * fine for the ledger — the delta is always its negation — but it is unreadable in a
 * UI or an email, where "ยอดปรับจากเครดิต/ยอดค้าง: -100.00" gave the member no way to
 * tell which of the two happened. Every display surface splits it into two separately
 * labelled, never-negative figures through this helper instead of formatting the raw
 * signed value.
 */
export function splitBalanceApplied(balanceAppliedSatang: number): BalanceBreakdown {
  return {
    creditAppliedSatang: Math.max(balanceAppliedSatang, 0),
    carriedDebtSatang: Math.max(-balanceAppliedSatang, 0),
  };
}
