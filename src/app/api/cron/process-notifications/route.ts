import { NextResponse } from "next/server";
import { isAuthorizedCronRequest } from "@/lib/auth/cron-auth";
import { processNotificationQueue } from "@/lib/notifications/process-queue";
import { processProblemReportAudits } from "@/lib/problem-reports/audit-outbox";

/** Requirement §6.2/§20.2: The server scheduler calls this route to process queued notification emails. */
export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [notifications, audits] = await Promise.allSettled([
    processNotificationQueue(),
    processProblemReportAudits(),
  ]);
  const reportAudits = audits.status === "fulfilled" ? audits.value : { failed: true };
  if (audits.status === "rejected") console.error("Problem report audit batch could not be processed");
  else if (audits.value.deferred) console.warn("Problem report audits deferred", audits.value.deferred);
  if (notifications.status === "rejected") {
    console.error("Notification batch could not be processed");
    return NextResponse.json({ failed: true, reportAudits }, { status: 500 });
  }
  return NextResponse.json({ ...notifications.value, reportAudits });
}
