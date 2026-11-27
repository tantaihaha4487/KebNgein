import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { AuthorizationError, requireActiveMember } from "@/lib/auth/session";
import { applyMemberCredit } from "@/lib/billing/apply-member-credit";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { enforceRateLimit } from "@/lib/http/rate-limit";
import { dbConnect } from "@/lib/db/connect";
import { PaymentModel } from "@/lib/db/models";
import { acquireCollectionMutationLock, releaseCollectionMutationLock, renewCollectionMutationLock } from "@/lib/billing/collection-mutation-lock";

/** Requirement §18.6: member spends their own credit on an open payment, from the web only. */
export async function POST(request: Request, { params }: { params: Promise<{ paymentId: string }> }) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;

  let user;
  try {
    user = await requireActiveMember();
  } catch (err) {
    if (err instanceof AuthorizationError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
  const rateLimited = await enforceRateLimit("memberMutation", user.id);
  if (rateLimited) return rateLimited;
  const { paymentId } = await params;
  if (!mongoose.isValidObjectId(paymentId)) return NextResponse.json({ error: "ไม่พบรายการที่ต้องชำระ" }, { status: 404 });
  if (!user.groupId) return NextResponse.json({ error: "ไม่พบรายการที่ต้องชำระ" }, { status: 404 });
  await dbConnect();
  const payment = await PaymentModel.findOne({ _id: paymentId, userId: user.id, groupId: user.groupId }, { collectionId: 1 }).lean();
  if (!payment) {
    const result = await applyMemberCredit(user.id, paymentId);
    return result.ok ? NextResponse.json(result) : NextResponse.json({ error: result.error }, { status: result.status });
  }
  const lock = await acquireCollectionMutationLock({ collectionId: payment.collectionId, groupId: user.groupId, mode: "payment" });
  if (!lock.ok) return NextResponse.json({ error: lock.error }, { status: lock.status });
  try {
    if (!await renewCollectionMutationLock({ collectionId: payment.collectionId, groupId: user.groupId, token: lock.token })) {
      return NextResponse.json({ error: "รายการนี้เพิ่งถูกยกเลิกหรืออัปเดต กรุณารีเฟรชหน้า" }, { status: 409 });
    }
    const result = await applyMemberCredit(user.id, paymentId);
    return result.ok
      ? NextResponse.json(result)
      : NextResponse.json({ error: result.error }, { status: result.status });
  } finally {
    await releaseCollectionMutationLock({ collectionId: payment.collectionId, groupId: user.groupId, token: lock.token });
  }
}
