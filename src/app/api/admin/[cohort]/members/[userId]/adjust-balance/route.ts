import { readFormBody } from "@/lib/http/request-body";
import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { AuthorizationError } from "@/lib/auth/session";
import { requireCohortAdminForRoute } from "@/lib/auth/cohort-route";
import { dbConnect } from "@/lib/db/connect";
import { UserModel } from "@/lib/db/models";
import { writeLedgerEntry } from "@/lib/balance/ledger";
import { writeAuditLog } from "@/lib/audit/log";
import { notifyCreditAvailable } from "@/lib/notifications/notify-credit-available";
import { bahtToSatang, isValidAmountBaht } from "@/lib/validation/amount";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { publicUrl } from "@/lib/http/public-url";

/** Requirement §18.4: admin manually adjusts a member's balance, with a required reason. */
export async function POST(request: Request, { params }: { params: Promise<{ cohort: string; userId: string }> }) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;

  let admin;
  let groupId: string;
  let cohortCode: string;
  try {
    const context = await requireCohortAdminForRoute(params);
    cohortCode = context.cohortCode;
    admin = context.user;
    groupId = context.groupId;
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }

  const { userId } = await params;
  const errorRedirect = (error: string) => {
    const url = publicUrl(`/admin/${cohortCode}/members/${userId}`, request);
    url.searchParams.set("error", error);
    return NextResponse.redirect(url, 303);
  };

  if (!mongoose.isValidObjectId(userId)) return errorRedirect("invalid-member");

  const bodyRead = await readFormBody(request);
  if (!bodyRead.ok) return bodyRead.response;
  const formData = bodyRead.value;
  const amountBaht = Number.parseFloat(String(formData.get("amountBaht") ?? ""));
  const reason = String(formData.get("reason") ?? "").trim();

  // Signed: an adjustment may legitimately be negative. isValidAmountBaht also rejects sub-satang
  // precision and anything too large to sum exactly, which bare isFinite let straight through.
  if (!isValidAmountBaht(amountBaht) || amountBaht === 0) return errorRedirect("invalid-amount");
  if (reason === "") return errorRedirect("reason-required");

  await dbConnect();
  const targetUser = await UserModel.findOne({ _id: userId, groupId });
  if (!targetUser || targetUser.status !== "active") {
    return errorRedirect("not-active");
  }
  if (!targetUser.studentRecordId) {
    return errorRedirect("no-student-record");
  }

  const amountDeltaSatang = bahtToSatang(amountBaht);
  const balanceAfterSatang = await writeLedgerEntry({
    userId: targetUser._id,
    studentRecordId: targetUser.studentRecordId,
    sourceType: "admin_adjustment",
    amountDeltaSatang,
    reason,
    actorUserId: admin.id,
  });

  await writeAuditLog({
    actorUserId: admin.id,
    actorEmail: admin.email ?? "",
    groupId,
    category: "balance",
    action: "admin_adjustment",
    entityType: "User",
    entityId: targetUser._id,
    metadata: { amountDeltaSatang, balanceAfterSatang, reason, targetEmail: targetUser.email },
  });

  // §18.6: only a credit-increasing adjustment is worth notifying about — a debt adjustment
  // gives the member nothing to spend.
  if (amountDeltaSatang > 0) {
    await notifyCreditAvailable(targetUser._id);
  }

  return NextResponse.redirect(publicUrl(`/admin/${cohortCode}/members/${userId}`, request), 303);
}
