import { apiSlipsSlipIdFileRouteMessages as messages } from "@/i18n/messages/th/payments/api-slips";

import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { AuthorizationError, requireUser } from "@/lib/auth/session";
import { dbConnect } from "@/lib/db/connect";
import { PaymentModel, SlipSubmissionModel } from "@/lib/db/models";
import { downloadSlipFile } from "@/lib/storage/gridfs";
import { canAccessSlipForCohort } from "@/lib/auth/cohort-access";
import { X_ROBOTS_TAG_VALUE } from "@/lib/security/bot-guard";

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
    return NextResponse.json({ error: messages.notFoundError }, { status: 404 });
  }

  await dbConnect();
  const slip = await SlipSubmissionModel.findById(slipId).lean();
  if (!slip) {
    return NextResponse.json({ error: messages.notFoundError }, { status: 404 });
  }

  const payment = await PaymentModel.findOne({ _id: slip.paymentId, groupId: slip.groupId }, { userId: 1, groupId: 1 }).lean();
  if (!payment) {
    return NextResponse.json({ error: messages.notFoundError }, { status: 404 });
  }

  if (!canAccessSlipForCohort(user, String(payment.userId), String(slip.groupId))) {
    return NextResponse.json({ error: messages.notFoundError }, { status: 404 });
  }

  const file = await downloadSlipFile(slip.gridfsFileId);
  if (!file) {
    return NextResponse.json({ error: messages.notFoundError }, { status: 404 });
  }

  return new NextResponse(new Uint8Array(file.buffer), {
    headers: {
      "Content-Type": file.contentType,
      "Content-Disposition": "inline",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": X_ROBOTS_TAG_VALUE,
      "Cache-Control": "private, max-age=0, no-store",
    },
  });
}
