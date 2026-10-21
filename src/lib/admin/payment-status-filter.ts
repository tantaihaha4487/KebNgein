export const PAYMENT_STATUS_FILTERS = [
  "pending_review",
  "unpaid",
  "rejected",
  "paid",
  "paid_by_credit",
] as const;

export type PaymentStatusFilter = (typeof PAYMENT_STATUS_FILTERS)[number] | "all";

const supportedStatuses = new Set<string>(PAYMENT_STATUS_FILTERS);

/** Unknown query values fall back to the review queue, matching the page's default. */
export function resolvePaymentStatusFilter(value: string): PaymentStatusFilter {
  if (value === "all") return "all";
  return supportedStatuses.has(value) ? value as PaymentStatusFilter : "pending_review";
}
