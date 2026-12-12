import { notFound } from "next/navigation";
import mongoose from "mongoose";
import { requireActiveMemberPage } from "@/lib/auth/page-session";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel, SlipSubmissionModel, UserModel } from "@/lib/db/models";
import { computeCreditApplication } from "@/lib/billing/apply-balance";
import { splitBalanceApplied } from "@/lib/billing/balance-breakdown";
import { countOwnOpenPayments } from "@/lib/billing/own-open-payments";
import { getCohortSettings } from "@/lib/cohorts";
import { resolveCollectionPaymentDestination } from "@/lib/payment-destination/resolve";
import { generatePromptPayQrDataUrl } from "@/lib/qr/promptpay";
import { createPaymentQrPath } from "@/lib/qr/qr-link";
import { getSlipReviewUploadCount, MAX_SLIP_UPLOADS_PER_REVIEW } from "@/lib/validation/slip-review-limit";
import type { PaymentStatus } from "@/lib/constants";

/** Everything the payment page and the Payment Sheet render. Only the member's own payment loads. */
export async function loadPaymentDetail(paymentId: string) {
  if (!mongoose.isValidObjectId(paymentId)) notFound();

  const user = await requireActiveMemberPage();
  if (!user.groupId) notFound();

  await dbConnect();
  const payment = await PaymentModel.findOne({ _id: paymentId, groupId: user.groupId, userId: user.id }).lean();
  if (!payment || String(payment.userId) !== user.id) notFound();

  const collection = await CollectionModel.findOne({ _id: payment.collectionId, groupId: user.groupId }).lean();
  if (!collection) notFound();

  const slipHistory = await SlipSubmissionModel.find({ paymentId: payment._id, groupId: user.groupId }).sort({ createdAt: -1 }).lean();
  const activeSlip = slipHistory.find((slip) => String(slip._id) === String(payment.activeSlipSubmissionId)) ?? null;
  const settings = resolveCollectionPaymentDestination(collection, await getCohortSettings(user.groupId));

  const status = payment.status as PaymentStatus;
  const cancelled = collection.status === "cancelled";
  const canPay = !cancelled && (status === "unpaid" || status === "rejected");
  const isReplacingPendingSlip = !cancelled && status === "pending_review";

  // Credit is only offered while the payment is still open. It reaches a payment created
  // before the credit existed — at creation time §18.3 always exhausts credit against the
  // new bill, so anything spendable here arrived later (overpayment or admin adjustment).
  const dbUser = await UserModel.findById(user.id, { balanceSatang: 1 }).lean();
  const balanceSatang = dbUser?.balanceSatang ?? 0;
  const creditApplication = computeCreditApplication(payment.netAmountDueSatang, balanceSatang);

  const qrDataUrl =
    settings.promptPayId && canPay && payment.netAmountDueSatang > 0
      ? await generatePromptPayQrDataUrl(settings.promptPayId, payment.netAmountDueSatang)
      : null;

  return {
    payment,
    collection,
    slipHistory,
    activeSlip,
    settings,
    status,
    cancelled,
    canPay,
    isReplacingPendingSlip,
    slipReplacementLimitReached: getSlipReviewUploadCount(payment) >= MAX_SLIP_UPLOADS_PER_REVIEW,
    ...splitBalanceApplied(payment.balanceAppliedSatang),
    balanceSatang,
    creditApplication,
    canApplyCredit: canPay && creditApplication.creditAppliedSatang > 0,
    qrDataUrl,
    qrPath: qrDataUrl ? createPaymentQrPath(paymentId) : null,
    openPaymentCount: canPay ? await countOwnOpenPayments({ userId: user.id, groupId: user.groupId }) : 0,
  };
}
