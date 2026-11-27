import { readFormBody } from "@/lib/http/request-body";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { AuthorizationError } from "@/lib/auth/session";
import { requireCohortAdminForRoute } from "@/lib/auth/cohort-route";
import { dbConnect } from "@/lib/db/connect";
import { BillingCycleModel } from "@/lib/db/models";
import { writeAuditLog } from "@/lib/audit/log";
import { bahtToSatang, isValidPositiveAmountBaht } from "@/lib/validation/amount";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { publicUrl } from "@/lib/http/public-url";

/**
 * Requirement §13.5: admins edit future cycle settings only — startDate,
 * nextRunAt, lastRunAt, and active are managed by run-due-cycles/toggle
 * routes, not this form, so editing never rewrites past collections or
 * scheduling state.
 */
export async function POST(request: Request, { params }: { params: Promise<{ cohort: string; billingCycleId: string }> }) {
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

  const { billingCycleId } = await params;
  const errorRedirect = (error: string) => {
    const url = publicUrl(`/admin/${cohortCode}/collections`, request);
    url.searchParams.set("error", error);
    return NextResponse.redirect(url, 303);
  };

  if (!mongoose.isValidObjectId(billingCycleId)) return errorRedirect("not-found");

  const bodyRead = await readFormBody(request);
  if (!bodyRead.ok) return bodyRead.response;
  const formData = bodyRead.value;
  const name = String(formData.get("name") ?? "").trim();
  const collectionTitleTemplate = String(formData.get("collectionTitleTemplate") ?? "").trim();
  const amountBaht = Number(formData.get("amountBaht"));
  const intervalDays = Number(formData.get("intervalDays"));
  const dueInDays = Number(formData.get("dueInDays"));
  const description = String(formData.get("description") ?? "").trim();

  if (!name) return errorRedirect("missing-name");
  if (!collectionTitleTemplate) return errorRedirect("missing-title-template");
  if (!isValidPositiveAmountBaht(amountBaht)) return errorRedirect("invalid-amount");
  if (!Number.isInteger(intervalDays) || intervalDays < 1) return errorRedirect("invalid-interval");
  if (!Number.isInteger(dueInDays) || dueInDays < 1) return errorRedirect("invalid-due-in-days");

  await dbConnect();
  const cycle = await BillingCycleModel.findOne({ _id: billingCycleId, groupId });
  if (!cycle) return errorRedirect("not-found");

  const amountSatang = bahtToSatang(amountBaht);
  const changedFields: string[] = [];
  if (name !== cycle.name) changedFields.push("name");
  if (collectionTitleTemplate !== cycle.collectionTitleTemplate) changedFields.push("collectionTitleTemplate");
  if (amountSatang !== cycle.amountSatang) changedFields.push("amountSatang");
  if (intervalDays !== cycle.intervalDays) changedFields.push("intervalDays");
  if (dueInDays !== cycle.dueInDays) changedFields.push("dueInDays");
  if ((description || null) !== cycle.description) changedFields.push("description");

  cycle.name = name;
  cycle.collectionTitleTemplate = collectionTitleTemplate;
  cycle.amountSatang = amountSatang;
  cycle.intervalDays = intervalDays;
  cycle.dueInDays = dueInDays;
  cycle.description = description || null;

  if (changedFields.length > 0) {
    await cycle.save();
    await writeAuditLog({
      actorUserId: admin.id,
      actorEmail: admin.email ?? "",
      groupId,
      category: "billing",
      action: "updated",
      entityType: "BillingCycle",
      entityId: cycle._id,
      metadata: { changedFields },
    });
  }

  return NextResponse.redirect(publicUrl(`/admin/${cohortCode}/collections`, request), 303);
}
