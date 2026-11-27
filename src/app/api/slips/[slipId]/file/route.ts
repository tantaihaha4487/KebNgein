import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { AuthorizationError, requireUser } from "@/lib/auth/session";
import { dbConnect } from "@/lib/db/connect";
import { PaymentModel, SlipSubmissionModel } from "@/lib/db/models";
import { downloadSlipFile } from "@/lib/storage/gridfs";
import { canAccessSlipForCohort } from "@/lib/auth/cohort-access";
import { enforceRateLimit } from "@/lib/http/rate-limit";
import { writeAuditLog } from "@/lib/audit/log";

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

  const rateLimited = await enforceRateLimit("fileDownload", user.id);
  if (rateLimited) return rateLimited;

  const { slipId } = await params;
  if (!mongoose.isValidObjectId(slipId)) {
    return NextResponse.json({ error: "ไม่พบไฟล์สลิป" }, { status: 404 });
  }

  await dbConnect();
  const slip = await SlipSubmissionModel.findById(slipId).lean();
  if (!slip) {
    return NextResponse.json({ error: "ไม่พบไฟล์สลิป" }, { status: 404 });
  }

  const payment = await PaymentModel.findOne({ _id: slip.paymentId, groupId: slip.groupId }, { userId: 1, groupId: 1 }).lean();
  if (!payment) {
    return NextResponse.json({ error: "ไม่พบไฟล์สลิป" }, { status: 404 });
  }

  if (!canAccessSlipForCohort(user, String(payment.userId), String(slip.groupId))) {
    return NextResponse.json({ error: "ไม่พบไฟล์สลิป" }, { status: 404 });
  }

  const file = await downloadSlipFile(slip.gridfsFileId);
  if (!file) {
    return NextResponse.json({ error: "ไม่พบไฟล์สลิป" }, { status: 404 });
  }

  if (String(payment.userId) !== user.id) {
    await writeAuditLog({
      actorUserId: user.id,
      actorEmail: user.email ?? "",
      groupId: slip.groupId,
      category: "payment",
      action: "slip_file_accessed",
      entityType: "SlipSubmission",
      entityId: slip._id,
      metadata: { paymentId: String(payment._id) },
    });
  }

  return new NextResponse(new Uint8Array(file.buffer), {
    headers: {
      "Content-Type": file.contentType,
      "Content-Disposition": "inline",
      "X-Robots-Tag": "noindex, nofollow, noarchive, nosnippet, noimageindex, noydir",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cross-Origin-Resource-Policy": "same-origin",
      "Cache-Control": "private, max-age=0, no-store",
    },
  });
}
