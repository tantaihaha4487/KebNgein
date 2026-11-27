import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { AuthorizationError } from "@/lib/auth/session";
import { requireCohortAdminForRoute } from "@/lib/auth/cohort-route";
import { dbConnect } from "@/lib/db/connect";
import { UserModel } from "@/lib/db/models";
import { recomputeUserBalance } from "@/lib/balance/ledger";
import { writeAuditLog } from "@/lib/audit/log";
import { publicUrl } from "@/lib/http/public-url";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";

/** Deliberate admin repair of the balance cache from its ledger source of truth. */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ cohort: string; userId: string }> }
) {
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
  const redirectWith = (key: "error" | "success", value: string) => {
    const url = publicUrl(`/admin/${cohortCode}/members/${userId}`, request);
    url.searchParams.set(key, value);
    return NextResponse.redirect(url, 303);
  };
  if (!mongoose.isValidObjectId(userId)) {
    return redirectWith("error", "invalid-member");
  }

  await dbConnect();
  const member = await UserModel.findOne({
    _id: userId,
    status: "active",
    groupId,
  }).lean();
  if (!member) return redirectWith("error", "invalid-member");

  const fromSatang = member.balanceSatang;
  const toSatang = await recomputeUserBalance(member._id);
  await writeAuditLog({
    actorUserId: admin.id,
    actorEmail: admin.email ?? "",
    groupId,
    category: "balance",
    action: "balance_recomputed",
    entityType: "User",
    entityId: member._id,
    metadata: { fromSatang, toSatang },
  });

  return redirectWith("success", "balance-recomputed");
}
