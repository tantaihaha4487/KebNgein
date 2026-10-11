import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { AuthorizationError, requireActiveMember } from "@/lib/auth/session";
import { applyMemberCredit } from "@/lib/billing/apply-member-credit";

/** Requirement §18.6: member spends their own credit on an open payment, from the web only. */
export async function POST(_request: Request, { params }: { params: Promise<{ paymentId: string }> }) {
  let user;
  try {
    user = await requireActiveMember();
  } catch (err) {
    if (err instanceof AuthorizationError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
  const { paymentId } = await params;
  if (!mongoose.isValidObjectId(paymentId)) return NextResponse.json({ error: "ไม่พบรายการที่ต้องชำระ" }, { status: 404 });
  const result = await applyMemberCredit(user.id, paymentId);
  return result.ok
    ? NextResponse.json(result)
    : NextResponse.json({ error: result.error }, { status: result.status });
}
