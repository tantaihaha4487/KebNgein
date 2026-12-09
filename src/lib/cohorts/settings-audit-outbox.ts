import { Types } from "mongoose";
import { writeAuditLog } from "@/lib/audit/log";
import { dbConnect } from "@/lib/db/connect";
import { CohortGroupModel, type CohortGroupDoc, type CohortSettingsDoc } from "@/lib/db/models/cohort-group.model";
import { maskBankAccountNumber } from "@/lib/validation/bank-account";
import { maskPromptPayId } from "@/lib/validation/promptpay-id";

type PendingSettingsAudit = NonNullable<CohortGroupDoc["pendingSettingsAudit"]>;
type EditableField = Exclude<keyof CohortSettingsDoc, "settingsRevision">;
/** The payment-channel fields the audit reads; the central account reuses the same builder. */
type AuditedSettings = Partial<Pick<CohortSettingsDoc,
  "promptPayEnabled" | "promptPayId" | "promptPayRecipientName" |
  "bankTransferEnabled" | "bankName" | "bankAccountNumber" | "bankAccountName">>;
const AUDIT_BATCH_SIZE = 20;
const AUDIT_RETRY_DELAY_MS = 5 * 60_000;

function auditDisplayName(name?: string): string {
  // An admin can paste a destination into a display-name field as well.
  return name?.replace(/[0-9๐-๙](?:[\s\p{Pd}]*[0-9๐-๙]){6,}/gu, "•••") ?? "";
}

function bankAuditDetails(settings: AuditedSettings) {
  return {
    enabled: settings.bankTransferEnabled === true,
    bankName: auditDisplayName(settings.bankName),
    bankAccountNumber: maskBankAccountNumber(settings.bankAccountNumber ?? ""),
    bankAccountName: auditDisplayName(settings.bankAccountName),
  };
}

export function buildSettingsAudit(
  actor: { id: string; email?: string | null },
  before: AuditedSettings,
  after: AuditedSettings,
  changedFields: readonly (EditableField | keyof AuditedSettings)[],
) {
  const entries = [{
    operationId: new Types.ObjectId(),
    action: "updated",
    metadata: { changedFields: [...changedFields] } as Record<string, unknown>,
  }];
  const promptPayDestinationChanged = changedFields.includes("promptPayId") || changedFields.includes("promptPayEnabled");
  const promptPayRecipientChanged = changedFields.includes("promptPayRecipientName");
  if (promptPayDestinationChanged || promptPayRecipientChanged) {
    entries.push({
      operationId: new Types.ObjectId(),
      action: promptPayDestinationChanged ? "promptpay_id_changed" : "promptpay_recipient_name_changed",
      metadata: {
        previous: maskPromptPayId(before.promptPayId ?? ""),
        next: maskPromptPayId(after.promptPayId ?? ""),
        previousEnabled: before.promptPayEnabled === true,
        nextEnabled: after.promptPayEnabled === true,
        ...(promptPayRecipientChanged && {
          previousRecipientName: auditDisplayName(before.promptPayRecipientName),
          nextRecipientName: auditDisplayName(after.promptPayRecipientName),
        }),
      },
    });
  }
  if (
    changedFields.includes("bankTransferEnabled") || changedFields.includes("bankName") ||
    changedFields.includes("bankAccountNumber") || changedFields.includes("bankAccountName")
  ) {
    entries.push({
      operationId: new Types.ObjectId(),
      action: "bank_account_changed",
      metadata: { previous: bankAuditDetails(before), next: bankAuditDetails(after) },
    });
  }
  const occurredAt = new Date();
  return {
    batchId: new Types.ObjectId(),
    actorUserId: new Types.ObjectId(actor.id),
    actorEmail: actor.email ?? "",
    occurredAt,
    nextAttemptAt: occurredAt,
    entries,
  };
}

export async function flushCohortSettingsAudit(
  groupId: Types.ObjectId,
  pending: PendingSettingsAudit | ReturnType<typeof buildSettingsAudit>,
  options?: { backoffOnFailure: boolean },
): Promise<boolean> {
  const filter = { _id: groupId, "pendingSettingsAudit.batchId": pending.batchId };
  try {
    // Per-row operation IDs also make partially delivered batches safe to replay.
    for (const entry of pending.entries) {
      await writeAuditLog({
        operationId: entry.operationId,
        occurredAt: pending.occurredAt,
        actorUserId: String(pending.actorUserId),
        actorEmail: pending.actorEmail ?? "",
        groupId,
        category: "settings",
        action: entry.action,
        entityType: "CohortGroup",
        entityId: groupId,
        metadata: entry.metadata,
      });
    }
    await CohortGroupModel.updateOne(filter, { $unset: { pendingSettingsAudit: 1 } }, { timestamps: false });
    return true;
  } catch {
    if (options?.backoffOnFailure) {
      await CohortGroupModel.updateOne(filter, {
        $max: { "pendingSettingsAudit.nextAttemptAt": new Date(Date.now() + AUDIT_RETRY_DELAY_MS) },
      }, { timestamps: false }).catch(() => undefined);
    }
    return false;
  }
}

export async function processCohortSettingsAudits() {
  await dbConnect();
  const cohorts = await CohortGroupModel.find(
    { "pendingSettingsAudit.nextAttemptAt": { $lte: new Date() } },
    { pendingSettingsAudit: 1 },
  ).sort({ "pendingSettingsAudit.nextAttemptAt": 1, _id: 1 }).limit(AUDIT_BATCH_SIZE).lean();
  let delivered = 0;
  let deferred = 0;
  for (const cohort of cohorts) {
    if (!cohort.pendingSettingsAudit) continue;
    if (await flushCohortSettingsAudit(cohort._id, cohort.pendingSettingsAudit, { backoffOnFailure: true })) delivered++;
    else deferred++;
  }
  return { delivered, deferred };
}
