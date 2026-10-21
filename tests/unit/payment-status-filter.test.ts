import test from "node:test";
import assert from "node:assert/strict";
import { PAYMENT_STATUS_FILTERS, resolvePaymentStatusFilter } from "@/lib/admin/payment-status-filter";

test("payment status filters allow only the supported statuses and all", () => {
  assert.equal(resolvePaymentStatusFilter("all"), "all");
  for (const status of PAYMENT_STATUS_FILTERS) {
    assert.equal(resolvePaymentStatusFilter(status), status);
  }
});

test("unknown payment status filters return to the pending review queue", () => {
  for (const status of ["", "overdue", "cancelled", "invalid", "pending_review\n"]) {
    assert.equal(resolvePaymentStatusFilter(status), "pending_review");
  }
});
