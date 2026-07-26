import type { PaymentStatus } from "@/lib/constants";

/** Persisted statuses that become the read-time display status "overdue" after the due date. */
export const OVERDUE_PERSISTED_STATUSES = ["unpaid", "rejected"] as const;

export function isOverdue(status: PaymentStatus, dueDate: Date, now: Date = new Date()): boolean {
  return OVERDUE_PERSISTED_STATUSES.some((candidate) => candidate === status) && dueDate.getTime() < now.getTime();
}

export function getDisplayPaymentStatus(status: PaymentStatus, dueDate: Date, now: Date = new Date()): PaymentStatus {
  return isOverdue(status, dueDate, now) ? "overdue" : status;
}
