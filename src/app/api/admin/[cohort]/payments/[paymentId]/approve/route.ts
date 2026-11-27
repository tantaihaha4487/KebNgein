import { apiAdminCohortPaymentsPaymentIdApproveRouteMessages as messages } from "@/i18n/messages/th/payments/api-admin";

import { readJsonBody } from "@/lib/http/request-body";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { z } from "zod";
import { AuthorizationError } from "@/lib/auth/session";
import { requireCohortAdminForRoute } from "@/lib/auth/cohort-route";
import { dbConnect } from "@/lib/db/connect";
import { PaymentModel } from "@/lib/db/models";
import { acquireCollectionMutationLock, releaseCollectionMutationLock, renewCollectionMutationLock } from "@/lib/billing/collection-mutation-lock";
import { isValidPositiveAmountBaht, bahtToSatang } from "@/lib/validation/amount";
import { approvePayment } from "@/lib/billing/approve-payment";
import { isSlipBankCode, isSlipTransactionReference } from "@/lib/billing/slip-transaction";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";

const approveBody = z.object({
  slipSubmissionId: z.string().regex(/^[a-f\d]{24}$/i),
  paidAmountBaht: z.number().refine(isValidPositiveAmountBaht),
  note: z.string().trim().max(1000).nullish(),
  manualSlipReview: z.object({
    confirmedBankDeposit: z.literal(true),
    reason: z.string().trim().max(1000).optional(),
    transaction: z.object({
      bankCode: z.string().trim().refine(isSlipBankCode),
      referenceId: z.string().trim().refine(isSlipTransactionReference),
    }).optional(),
  }).optional(),
  confirmDistinctReference: z.literal(true).optional(),
  correctedOcr: z.object({
    amountBaht: z.number().optional(),
    dateTime: z.string().max(80).optional(),
    referenceId: z.string().max(200).optional(),
  }).optional(),
});

/** Requirement §17.4: admin approves a pending_review payment. */
export async function POST(request: Request, { params }: { params: Promise<{ cohort: string; paymentId: string }> }) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;

  let admin;
  let groupId: string;
  try {
    const context = await requireCohortAdminForRoute(params);
    admin = context.user;
    groupId = context.groupId;
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }

  const { paymentId } = await params;
  if (!mongoose.isValidObjectId(paymentId)) {
    return NextResponse.json({ error: messages.notFoundError }, { status: 404 });
  }

  const bodyRead = await readJsonBody(request);
  if (!bodyRead.ok) return bodyRead.response;
  const parsed = approveBody.safeParse(bodyRead.value);
  if (!parsed.success) return NextResponse.json({ error: messages.error }, { status: 400 });
  const body = parsed.data;
  await dbConnect();
  const payment = await PaymentModel.findOne({ _id: paymentId, groupId }, { collectionId: 1 }).lean();
  if (!payment) {
    return NextResponse.json({ error: messages.notFoundError }, { status: 404 });
  }
  const lock = await acquireCollectionMutationLock({ collectionId: payment.collectionId, groupId, mode: "payment" });
  if (!lock.ok) return NextResponse.json({ error: lock.error }, { status: lock.status });
  try {
    if (!await renewCollectionMutationLock({ collectionId: payment.collectionId, groupId, token: lock.token })) {
      return NextResponse.json({ error: messages.error2 }, { status: 409 });
    }
    const result = await approvePayment({
      paymentId,
      groupId,
      expectedSlipSubmissionId: body.slipSubmissionId,
      paidAmountSatang: bahtToSatang(body.paidAmountBaht),
      note: body.note,
      correctedOcr: body.correctedOcr,
      manualSlipReview: body.manualSlipReview,
      confirmDistinctReference: body.confirmDistinctReference,
      admin,
    });
    if (!result.ok) {
      return NextResponse.json({ error: result.error, ...(result.code && { code: result.code }) }, { status: result.status });
    }
    return NextResponse.json({ ok: true });
  } finally {
    await releaseCollectionMutationLock({ collectionId: payment.collectionId, groupId, token: lock.token });
  }
}
