import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { AuthorizationError, isActiveAdmin, requireUser } from "@/lib/auth/session";
import { dbConnect } from "@/lib/db/connect";
import { PaymentModel, SlipSubmissionModel } from "@/lib/db/models";
import { downloadSlipFile } from "@/lib/storage/gridfs";

/**
 * Slip-privacy boundary (AGENTS.md): only the payment's owner or an admin may fetch the raw
 * slip bytes. Every failure path (missing slip, missing payment, not the owner, not an admin)
 * returns the same 404 so existence can't be inferred by response shape (§28.3 safe errors).
 */
export async function GET(_request: Request, { params }: { params: Promise<{ slipId: string }> }) {
  let user;
  try {
    user = await requireUser();
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }

  const { slipId } = await params;
  if (!mongoose.isValidObjectId(slipId)) {
    return NextResponse.json({ error: "ไม่พบไฟล์สลิป" }, { status: 404 });
  }

  await dbConnect();
  const slip = await SlipSubmissionModel.findById(slipId).lean();
  if (!slip) {
    return NextResponse.json({ error: "ไม่พบไฟล์สลิป" }, { status: 404 });
  }

  const payment = await PaymentModel.findById(slip.paymentId, { userId: 1 }).lean();
  if (!payment) {
    return NextResponse.json({ error: "ไม่พบไฟล์สลิป" }, { status: 404 });
  }

  // Admin status is re-read from the database rather than taken from the JWT claim, which can be
  // up to 12h stale — a demoted admin must not keep pulling every member's slips. Only the
  // non-owner path pays for it, so a member fetching their own slip adds no query.
  const isOwner = String(payment.userId) === user.id;
  if (!isOwner && !(await isActiveAdmin(user.id))) {
    return NextResponse.json({ error: "ไม่พบไฟล์สลิป" }, { status: 404 });
  }

  const file = await downloadSlipFile(slip.gridfsFileId);
  if (!file) {
    return NextResponse.json({ error: "ไม่พบไฟล์สลิป" }, { status: 404 });
  }

  return new NextResponse(new Uint8Array(file.buffer), {
    headers: {
      "Content-Type": file.contentType,
      "Cache-Control": "private, max-age=0, no-store",
    },
  });
}
