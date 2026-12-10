import { writeAuditLog } from "@/lib/audit/log";
import { dbConnect } from "@/lib/db/connect";
import { AppSettingsModel, APP_SETTINGS_ID, type AppSettingsDoc } from "@/lib/db/models/app-settings.model";
import type { buildSettingsAudit } from "@/lib/cohorts/settings-audit-outbox";

type PendingAudit = NonNullable<AppSettingsDoc["pendingPaymentChannelsAudit"]> | ReturnType<typeof buildSettingsAudit>;
const AUDIT_RETRY_DELAY_MS = 5 * 60_000;

/**
 * Delivers a committed central-account change as system-level (null cohort) settings audit rows.
 * Per-row operation IDs make a partially delivered batch safe to replay from the cron.
 */
export async function flushCentralPaymentChannelsAudit(
  pending: PendingAudit,
  options?: { backoffOnFailure: boolean },
): Promise<boolean> {
  const filter = { _id: APP_SETTINGS_ID, "pendingPaymentChannelsAudit.batchId": pending.batchId };
  try {
    for (const entry of pending.entries) {
      await writeAuditLog({
        operationId: entry.operationId,
        occurredAt: pending.occurredAt,
        actorUserId: String(pending.actorUserId),
        actorEmail: pending.actorEmail ?? "",
        groupId: null,
        category: "settings",
        action: entry.action,
        entityType: "AppSettings",
        entityId: APP_SETTINGS_ID,
        metadata: { ...entry.metadata, paymentDestinationSource: "system_default" },
      });
    }
    await AppSettingsModel.updateOne(filter, { $unset: { pendingPaymentChannelsAudit: 1 } }, { timestamps: false });
    return true;
  } catch {
    if (options?.backoffOnFailure) {
      await AppSettingsModel.updateOne(filter, {
        $max: { "pendingPaymentChannelsAudit.nextAttemptAt": new Date(Date.now() + AUDIT_RETRY_DELAY_MS) },
      }, { timestamps: false }).catch(() => undefined);
    }
    return false;
  }
}

/** Cron retry for an audit batch whose request ended before delivery. */
export async function processCentralPaymentChannelsAudits() {
  await dbConnect();
  const settings = await AppSettingsModel.findOne(
    { _id: APP_SETTINGS_ID, "pendingPaymentChannelsAudit.nextAttemptAt": { $lte: new Date() } },
    { pendingPaymentChannelsAudit: 1 },
  ).lean();
  if (!settings?.pendingPaymentChannelsAudit) return { delivered: 0, deferred: 0 };
  const delivered = await flushCentralPaymentChannelsAudit(settings.pendingPaymentChannelsAudit, { backoffOnFailure: true });
  return { delivered: delivered ? 1 : 0, deferred: delivered ? 0 : 1 };
}
