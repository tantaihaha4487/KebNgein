/**
 * Plain, serialisable data shapes passed from server pages to the finance chart client
 * components (`src/components/charts/*`). Pure types only — no mongoose — so client code
 * can import this file directly. Money is integer satang; dates are ISO strings.
 */

/** One calendar month in Asia/Bangkok, oldest first. `month` is "YYYY-MM" (Gregorian). */
export type TreasuryMonthPoint = {
  month: string;
  incomeSatang: number;
  expenseSatang: number;
  /** Central-fund balance at the end of this month; the last point equals the live balance. */
  balanceSatang: number;
};

export type IncomeSourceBreakdown = {
  openingBalanceSatang: number;
  collectedSatang: number;
  manualIncomeSatang: number;
};

/** Payment counts across active (non-cancelled) collections, using display status. */
export type PaymentStatusCounts = {
  paid: number;
  paid_by_credit: number;
  pending_review: number;
  unpaid: number;
  rejected: number;
  overdue: number;
};

export type CollectionProgressRow = {
  id: string;
  title: string;
  dueDate: string;
  paidSatang: number;
  pendingReviewSatang: number;
  /** Net due still open and not yet past the due date. */
  outstandingSatang: number;
  /** Net due still open (unpaid/rejected) after the due date. */
  overdueSatang: number;
};

/** Cumulative cash received for one collection, one point per Bangkok day with activity. */
export type CollectionTimelinePoint = {
  date: string; // "YYYY-MM-DD"
  cumulativePaidSatang: number;
};

export type CollectionChartData = {
  collectionStatus: "active" | "completed" | "cancelled";
  targetSatang: number;
  statusCounts: PaymentStatusCounts;
  timeline: CollectionTimelinePoint[];
};
