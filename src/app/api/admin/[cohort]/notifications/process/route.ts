import { NextResponse } from "next/server";
import { AuthorizationError } from "@/lib/auth/session";
import { requireCohortAdminForRoute } from "@/lib/auth/cohort-route";
import { getSettings } from "@/lib/settings/get-settings";
import { processNotificationQueue } from "@/lib/notifications/process-queue";
import { writeAuditLog } from "@/lib/audit/log";
import { publicUrl } from "@/lib/http/public-url";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";

/** Manual admin fallback using the exact same logic as the /api/cron/process-notifications route. */
export async function POST(request: Request, { params }: { params: Promise<{ cohort: string }> }) {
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

  const settings = await getSettings();
  const result = await processNotificationQueue({ groupId });

  await writeAuditLog({
    actorUserId: admin.id,
    actorEmail: admin.email ?? "",
    groupId,
    category: "notification",
    action: "manual_process_queue",
    entityType: "NotificationJob",
    metadata: result,
  });

  const url = publicUrl(`/admin/${cohortCode}/notifications`, request);
  url.searchParams.set("processed", "1");
  url.searchParams.set("claimed", String(result.claimed));
  url.searchParams.set("sent", String(result.sent));
  url.searchParams.set("failed", String(result.failed));
  url.searchParams.set("cancelled", String(result.cancelled));
  if (result.budgetExhausted) url.searchParams.set("budgetExhausted", "1");
  if (!settings.emailSendingEnabled) url.searchParams.set("sendingDisabled", "1");
  return NextResponse.redirect(url, 303);
}
