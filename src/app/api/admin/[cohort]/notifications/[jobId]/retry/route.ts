import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { AuthorizationError } from "@/lib/auth/session";
import { requireCohortAdminForRoute } from "@/lib/auth/cohort-route";
import { dbConnect } from "@/lib/db/connect";
import { NotificationJobModel } from "@/lib/db/models";
import { retryNotificationJob } from "@/lib/notifications/retry-job";
import { writeAuditLog } from "@/lib/audit/log";
import { publicUrl } from "@/lib/http/public-url";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";

/** Requirement §20.4/§20.5: admin manually retries a terminally-failed (or setting-cancelled) notification job. */
export async function POST(request: Request, { params }: { params: Promise<{ cohort: string; jobId: string }> }) {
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

  const { jobId } = await params;

  const errorRedirect = (error: string) => {
    const url = publicUrl(`/admin/${cohortCode}/notifications`, request);
    url.searchParams.set("error", error);
    return NextResponse.redirect(url, 303);
  };

  if (!mongoose.isValidObjectId(jobId)) return errorRedirect("not-found");

  await dbConnect();
  const job = await retryNotificationJob(jobId, new Date(), groupId);
  if (!job) {
    const exists = await NotificationJobModel.exists({ _id: jobId, groupId });
    return errorRedirect(exists ? "not-retryable" : "not-found");
  }

  await writeAuditLog({
    actorUserId: admin.id,
    actorEmail: admin.email ?? "",
    groupId,
    category: "notification",
    action: "manual_retry",
    entityType: "NotificationJob",
    entityId: job._id,
    metadata: { type: job.type, recipientEmail: job.recipientEmail },
  });

  return NextResponse.redirect(publicUrl(`/admin/${cohortCode}/notifications`, request), 303);
}
