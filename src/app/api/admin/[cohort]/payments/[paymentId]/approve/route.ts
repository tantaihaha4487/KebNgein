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
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { enforceRateLimit } from "@/lib/http/rate-limit";

const approveBody = z.object({
  slipSubmissionId: z.string().regex(/^[a-f\d]{24}$/i),
  paidAmountBaht: z.number().refine(isValidPositiveAmountBaht),
  note: z.string().trim().max(1000).nullish(),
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

  const rateLimited = await enforceRateLimit("adminMutation", admin.id);
  if (rateLimited) return rateLimited;

  const { paymentId } = await params;
  if (!mongoose.isValidObjectId(paymentId)) {
    return NextResponse.json({ error: "ไม่พบรายการที่ต้องตรวจสอบ" }, { status: 404 });
  }

  const bodyRead = await readJsonBody(request);
  if (!bodyRead.ok) return bodyRead.response;
  const parsed = approveBody.safeParse(bodyRead.value);
  if (!parsed.success) return NextResponse.json({ error: "ข้อมูลการตรวจสลิปไม่ถูกต้อง กรุณารีเฟรชหน้าแล้วลองใหม่" }, { status: 400 });
  const body = parsed.data;
  await dbConnect();
  const payment = await PaymentModel.findOne({ _id: paymentId, groupId }, { collectionId: 1 }).lean();
  if (!payment) {
    return NextResponse.json({ error: "ไม่พบรายการที่ต้องตรวจสอบ" }, { status: 404 });
  }
  const lock = await acquireCollectionMutationLock({ collectionId: payment.collectionId, groupId, mode: "payment" });
  if (!lock.ok) return NextResponse.json({ error: lock.error }, { status: lock.status });
  try {
    if (!await renewCollectionMutationLock({ collectionId: payment.collectionId, groupId, token: lock.token })) {
      return NextResponse.json({ error: "รายการนี้เพิ่งถูกยกเลิกหรืออัปเดต กรุณารีเฟรชหน้า" }, { status: 409 });
    }
    const result = await approvePayment({
      paymentId,
      groupId,
      expectedSlipSubmissionId: body.slipSubmissionId,
      paidAmountSatang: bahtToSatang(body.paidAmountBaht),
      note: body.note,
      correctedOcr: body.correctedOcr,
      admin,
    });
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ ok: true });
  } finally {
    await releaseCollectionMutationLock({ collectionId: payment.collectionId, groupId, token: lock.token });
  }
}
