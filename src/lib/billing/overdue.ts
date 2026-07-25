import type { PaymentStatus } from "@/lib/constants";

export function isOverdue(status: PaymentStatus, dueDate: Date): boolean {
  return (status === "unpaid" || status === "rejected") && dueDate.getTime() < Date.now();
}

export function getDisplayPaymentStatus(status: PaymentStatus, dueDate: Date): PaymentStatus {
  return isOverdue(status, dueDate) ? "overdue" : status;
}
