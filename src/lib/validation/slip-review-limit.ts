export const MAX_SLIP_UPLOADS_PER_REVIEW = 5;

export function getSlipReviewUploadCount(payment: {
  status?: string | null;
  pendingSlipReview?: { uploadCount: number } | null;
}): number {
  // Existing pending rows already have an initial upload but no stored counter.
  return payment.status === "pending_review" ? (payment.pendingSlipReview?.uploadCount ?? 1) : 0;
}
