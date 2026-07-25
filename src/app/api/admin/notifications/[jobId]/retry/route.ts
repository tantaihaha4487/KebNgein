import { NextResponse } from "next/server";
import { AuthorizationError, requireAdmin } from "@/lib/auth/session";
import { dbConnect } from "@/lib/db/connect";
import { NotificationJobModel } from "@/lib/db/models";
import { writeAuditLog } from "@/lib/audit/log";

/** Requirement §20.4/§20.5: admin manually retries a terminally-failed (or setting-cancelled) notification job. */
export async function POST(request: Request, { params }: { params: Promise<{ jobId: string }> }) {
  let admin;
  try {
    admin = await requireAdmin();
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }

  const { jobId } = await params;

  const errorRedirect = (error: string) => {
    const url = new URL("/admin/notifications", request.url);
    url.searchParams.set("error", error);
    return NextResponse.redirect(url, 303);
  };

  await dbConnect();
  const job = await NotificationJobModel.findById(jobId);
  if (!job) return errorRedirect("not-found");
  const leaseExpired =
    job.status === "processing" &&
    (!job.leaseExpiresAt || job.leaseExpiresAt <= new Date());
  if (
    job.status !== "failed" &&
    job.status !== "cancelled" &&
    !leaseExpired
  ) {
    return errorRedirect("not-retryable");
  }

  job.status = "queued";
  job.attempts = 0;
  job.lastError = null;
  job.leaseExpiresAt = null;
  job.scheduledFor = new Date();
  await job.save();

  await writeAuditLog({
    actorUserId: admin.id,
    actorEmail: admin.email ?? "",
    category: "notification",
    action: "manual_retry",
    entityType: "NotificationJob",
    entityId: job._id,
    metadata: { type: job.type, recipientEmail: job.recipientEmail },
  });

  return NextResponse.redirect(new URL("/admin/notifications", request.url), 303);
}
