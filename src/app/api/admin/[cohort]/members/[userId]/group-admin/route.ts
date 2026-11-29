import { apiAdminCohortMembersUserIdGroupAdminRouteMessages as messages } from "@/i18n/messages/th/admin/api-admin";

import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { AuthorizationError, requireSuperAdmin } from "@/lib/auth/session";
import { dbConnect } from "@/lib/db/connect";
import { UserModel } from "@/lib/db/models";
import { getCohortByCode } from "@/lib/cohorts";
import { setGroupAdmin } from "@/lib/admin-roles";
import { CohortServiceError } from "@/lib/cohorts/service-error";
import { readFormBody } from "@/lib/http/request-body";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { publicUrl } from "@/lib/http/public-url";

/** Super-admin-only Group admin appointment scoped to the cohort in the route. */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ cohort: string; userId: string }> }
) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;

  let admin;
  try {
    admin = await requireSuperAdmin();
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }

  const { cohort: cohortCode, userId } = await params;
  if (!mongoose.isValidObjectId(userId)) {
    return NextResponse.json({ error: messages.notFoundError }, { status: 404 });
  }
  const cohort = await getCohortByCode(cohortCode);
  if (!cohort) return NextResponse.json({ error: messages.notFoundError2 }, { status: 404 });

  const bodyRead = await readFormBody(request);
  if (!bodyRead.ok) return bodyRead.response;
  const enabledValue = String(bodyRead.value.get("enabled") ?? "");
  if (enabledValue !== "true" && enabledValue !== "false") {
    return NextResponse.json({ error: messages.error }, { status: 400 });
  }

  await dbConnect();
  const target = await UserModel.findOne({ _id: userId, groupId: cohort._id }, { _id: 1 }).lean();
  if (!target) return NextResponse.json({ error: messages.notFoundError }, { status: 404 });

  try {
    await setGroupAdmin(userId, enabledValue === "true", {
      id: admin.id,
      email: admin.email ?? "",
    });
  } catch (error) {
    if (error instanceof CohortServiceError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }

  return NextResponse.redirect(publicUrl(`/admin/${cohortCode}/members`, request), 303);
}
