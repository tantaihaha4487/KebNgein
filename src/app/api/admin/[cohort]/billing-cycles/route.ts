import { apiAdminCohortBillingCyclesRouteMessages as messages } from "@/i18n/messages/th/admin/api-admin";

import { readFormBody } from "@/lib/http/request-body";
import { NextResponse } from "next/server";
import { AuthorizationError } from "@/lib/auth/session";
import { requireCohortAdminForRoute } from "@/lib/auth/cohort-route";
import { dbConnect } from "@/lib/db/connect";
import { BillingCycleModel } from "@/lib/db/models";
import { writeAuditLog } from "@/lib/audit/log";
import { bahtToSatang, isValidPositiveAmountBaht } from "@/lib/validation/amount";
import { DEFAULT_DUE_IN_DAYS } from "@/lib/constants";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { publicUrl } from "@/lib/http/public-url";

type CohortGuard = typeof requireCohortAdminForRoute;

/** Requirement §13.2: create a recurring billing cycle. */
export function createBillingCyclePost(guard: CohortGuard = requireCohortAdminForRoute) {
  return async function POST(request: Request, { params }: { params: Promise<{ cohort: string }> }) {
    const crossSite = rejectCrossSiteRequest(request);
    if (crossSite) return crossSite;

    let admin;
    let groupId: string;
    let cohortCode: string;
    try {
      const context = await guard(params);
      cohortCode = context.cohortCode;
      admin = context.user;
      groupId = context.groupId;
      if (context.cohort.status === "archived") {
        return NextResponse.json(
          { error: messages.error },
          { status: 409 }
        );
      }
    } catch (err) {
      if (err instanceof AuthorizationError) {
        return NextResponse.json({ error: err.message }, { status: err.status });
      }
      throw err;
    }

    const bodyRead = await readFormBody(request);
    if (!bodyRead.ok) return bodyRead.response;
    const formData = bodyRead.value;
    const name = String(formData.get("name") ?? "").trim();
    const collectionTitleTemplate = String(formData.get("collectionTitleTemplate") ?? "").trim();
    const amountBaht = Number(formData.get("amountBaht"));
    const intervalDays = Number(formData.get("intervalDays"));
    const dueInDays = Number(formData.get("dueInDays") || DEFAULT_DUE_IN_DAYS);
    const startDateInput = String(formData.get("startDate") ?? "");
    const description = String(formData.get("description") ?? "").trim();

  // Back to the form that was just submitted, not to the list — the create form lives on
  // /admin/{cohort}/collections/new's recurring tab, and dumping the admin on the list after a
  // validation error would throw away everything they typed with nowhere to retype it.
    const errorRedirect = (error: string) => {
      const url = publicUrl(`/admin/${cohortCode}/collections/new`, request);
      url.searchParams.set("type", "recurring");
      url.searchParams.set("error", error);
      return NextResponse.redirect(url, 303);
    };

    if (!name) return errorRedirect("missing-name");
    if (!collectionTitleTemplate) return errorRedirect("missing-title-template");
    if (!isValidPositiveAmountBaht(amountBaht)) return errorRedirect("invalid-amount");
    if (!Number.isInteger(intervalDays) || intervalDays < 1) return errorRedirect("invalid-interval");
    if (!Number.isInteger(dueInDays) || dueInDays < 1) return errorRedirect("invalid-due-in-days");
    const startDate = new Date(startDateInput);
    if (Number.isNaN(startDate.getTime())) return errorRedirect("invalid-start-date");

    await dbConnect();
    const cycle = await BillingCycleModel.create({
      groupId,
      name,
      collectionTitleTemplate,
      amountSatang: bahtToSatang(amountBaht),
      intervalDays,
      startDate,
      dueInDays,
      description: description || null,
      active: true,
      nextRunAt: startDate,
      createdBy: admin.id,
    });

    await writeAuditLog({
      actorUserId: admin.id,
      actorEmail: admin.email ?? "",
      groupId,
      category: "billing",
      action: "created",
      entityType: "BillingCycle",
      entityId: cycle._id,
      metadata: { name, amountSatang: cycle.amountSatang, intervalDays },
    });

    return NextResponse.redirect(publicUrl(`/admin/${cohortCode}/collections`, request), 303);
  };
}

export const POST = createBillingCyclePost();
