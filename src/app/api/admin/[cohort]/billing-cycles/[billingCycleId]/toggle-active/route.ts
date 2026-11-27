import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { AuthorizationError } from "@/lib/auth/session";
import { requireCohortAdminForRoute } from "@/lib/auth/cohort-route";
import { dbConnect } from "@/lib/db/connect";
import { BillingCycleModel } from "@/lib/db/models";
import { writeAuditLog } from "@/lib/audit/log";
import { publicUrl } from "@/lib/http/public-url";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";

/** Requirement §13.5: pause/resume a billing cycle — always audited. */
export async function POST(request: Request, { params }: { params: Promise<{ cohort: string; billingCycleId: string }> }) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;

  let admin;
  let groupId: string;
  let cohortCode: string;
  let cohortStatus: "active" | "archived";
  try {
    const context = await requireCohortAdminForRoute(params);
    cohortCode = context.cohortCode;
    admin = context.user;
    groupId = context.groupId;
    cohortStatus = context.cohort.status;
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }

  const { billingCycleId } = await params;
  const errorRedirect = (error: string) => {
    const url = publicUrl(`/admin/${cohortCode}/collections`, request);
    url.searchParams.set("error", error);
    return NextResponse.redirect(url, 303);
  };

  if (!mongoose.isValidObjectId(billingCycleId)) return errorRedirect("not-found");

  await dbConnect();
  const cycle = await BillingCycleModel.findOne({ _id: billingCycleId, groupId });
  if (!cycle) {
    return errorRedirect("not-found");
  }

  if (cohortStatus === "archived" && !cycle.active) {
    return errorRedirect("cohort-closed");
  }

  cycle.active = !cycle.active;
  await cycle.save();

  await writeAuditLog({
    actorUserId: admin.id,
    actorEmail: admin.email ?? "",
    groupId,
    category: "billing",
    action: cycle.active ? "resumed" : "paused",
    entityType: "BillingCycle",
    entityId: cycle._id,
    metadata: { name: cycle.name },
  });

  return NextResponse.redirect(publicUrl(`/admin/${cohortCode}/collections`, request), 303);
}
