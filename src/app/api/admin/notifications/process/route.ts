import { NextResponse } from "next/server";
import { AuthorizationError, requireAdmin } from "@/lib/auth/session";
import { getSettings } from "@/lib/settings/get-settings";
import { processNotificationQueue } from "@/lib/notifications/process-queue";
import { writeAuditLog } from "@/lib/audit/log";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";

/** Manual admin fallback using the exact same logic as the /api/cron/process-notifications route. */
export async function POST(request: Request) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;

  let admin;
  try {
    admin = await requireAdmin();
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }

  const settings = await getSettings();
  const result = await processNotificationQueue();

  await writeAuditLog({
    actorUserId: admin.id,
    actorEmail: admin.email ?? "",
    category: "notification",
    action: "manual_process_queue",
    entityType: "NotificationJob",
    metadata: result,
  });

  const url = new URL("/admin/notifications", request.url);
  url.searchParams.set("processed", "1");
  url.searchParams.set("claimed", String(result.claimed));
  url.searchParams.set("sent", String(result.sent));
  url.searchParams.set("failed", String(result.failed));
  url.searchParams.set("cancelled", String(result.cancelled));
  if (result.budgetExhausted) url.searchParams.set("budgetExhausted", "1");
  if (!settings.emailSendingEnabled) url.searchParams.set("sendingDisabled", "1");
  return NextResponse.redirect(url, 303);
}
