import { processSlipUploadEffects } from "@/lib/billing/slip-upload-outbox";
import { NextResponse } from "next/server";
import { isAuthorizedCronRequest } from "@/lib/auth/cron-auth";
import { processCohortSettingsAudits } from "@/lib/cohorts/settings-audit-outbox";
import { processNotificationQueue } from "@/lib/notifications/process-queue";
import { processProblemReportAudits } from "@/lib/problem-reports/audit-outbox";
import { processPendingExternalVerifications } from "@/lib/slip-verification/process-queue";

/** Requirement §6.2/§20.2: The server scheduler calls this route to process queued notification emails. */
export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [notifications, audits, settingsAudits, slipPipeline] = await Promise.allSettled([
    processNotificationQueue(),
    processProblemReportAudits(),
    processCohortSettingsAudits(),
    (async () => {
      // Flush upload effects before draining verification jobs so newly attached slips
      // are published before the external-verification worker runs.
      const slipUploadEffects = await processSlipUploadEffects();
      const externalSlipVerifications = await processPendingExternalVerifications();
      return { slipUploadEffects, externalSlipVerifications };
    })(),
  ]);
  const reportAudits = audits.status === "fulfilled" ? audits.value : { failed: true };
  const cohortSettingsAudits = settingsAudits.status === "fulfilled" ? settingsAudits.value : { failed: true };
  if (audits.status === "rejected") console.error("Problem report audit batch could not be processed");
  else if (audits.value.deferred) console.warn("Problem report audits deferred", audits.value.deferred);
  if (settingsAudits.status === "rejected") console.error("Cohort settings audit batch could not be processed");
  else if (settingsAudits.value.deferred) console.warn("Cohort settings audits deferred", settingsAudits.value.deferred);

  const slipUploadEffects =
    slipPipeline.status === "fulfilled" ? slipPipeline.value.slipUploadEffects : { failed: true };
  const externalSlipVerifications =
    slipPipeline.status === "fulfilled" ? slipPipeline.value.externalSlipVerifications : { failed: true };
  if (slipPipeline.status === "rejected") {
    console.error("Slip upload effects / external verification pipeline could not be processed");
  } else {
    if (slipPipeline.value.slipUploadEffects.deferred) {
      console.warn("Slip upload effects deferred", slipPipeline.value.slipUploadEffects.deferred);
    }
    if (slipPipeline.value.externalSlipVerifications.deferred) {
      console.warn("External slip verifications deferred", slipPipeline.value.externalSlipVerifications.deferred);
    }
  }

  if (notifications.status === "rejected") {
    console.error("Notification batch could not be processed");
    return NextResponse.json({ failed: true, reportAudits, cohortSettingsAudits, slipUploadEffects, externalSlipVerifications }, { status: 500 });
  }
  return NextResponse.json({ ...notifications.value, reportAudits, cohortSettingsAudits, slipUploadEffects, externalSlipVerifications });
}
