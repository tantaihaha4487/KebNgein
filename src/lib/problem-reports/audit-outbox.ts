import type { Types } from "mongoose";
import { writeAuditLog } from "@/lib/audit/log";
import { dbConnect } from "@/lib/db/connect";
import { ProblemReportModel, type ProblemReportDoc } from "@/lib/db/models/problem-report.model";

type PendingAudit = NonNullable<ProblemReportDoc["pendingAudit"]>;
const AUDIT_BATCH_SIZE = 20;
const AUDIT_RETRY_DELAY_MS = 5 * 60_000;

export async function flushProblemReportAudit(id: string, groupId: Types.ObjectId, pending: PendingAudit, options?: { backoffOnFailure: boolean }): Promise<boolean> {
  const pendingFilter = { _id: id, "pendingAudit.operationId": pending.operationId };
  try {
    // The durable operation ID makes concurrent delivery and retries safe even if the
    // central audit was written but clearing the embedded entry failed.
    const action = pending.action ?? "problem_report_updated";
    const metadata = action === "problem_report_created"
      ? { reportCategory: pending.reportCategory ?? "other", hasScreenshot: pending.hasScreenshot ?? false }
      : {
          previousStatus: pending.previousStatus ?? "new",
          status: pending.status ?? "new",
          sentReply: pending.sentReply ?? false,
        };
    await writeAuditLog({
      operationId: pending.operationId, occurredAt: pending.occurredAt,
      actorUserId: String(pending.actorUserId),
      actorEmail: pending.actorEmail ?? "",
      groupId, category: "admin", action,
      entityType: "problem_report", entityId: id,
      metadata,
    });
    await ProblemReportModel.updateOne(pendingFilter, { $unset: { pendingAudit: 1 } }, { timestamps: false });
    return true;
  } catch {
    // Keep the original write if either delivery or cleanup fails. Delay bad entries
    // so a batch can still pick up other reports waiting behind them.
    if (options?.backoffOnFailure) await ProblemReportModel.updateOne(pendingFilter, {
      $max: { "pendingAudit.nextAttemptAt": new Date(Date.now() + AUDIT_RETRY_DELAY_MS) },
    }, { timestamps: false }).catch(() => undefined);
    return false;
  }
}

export async function processProblemReportAudits() {
  await dbConnect();
  const rows = await ProblemReportModel.find(
    { "pendingAudit.nextAttemptAt": { $lte: new Date() } },
    { groupId: 1 },
  ).select("+pendingAudit").sort({ "pendingAudit.nextAttemptAt": 1, _id: 1 }).limit(AUDIT_BATCH_SIZE).lean();
  let delivered = 0;
  let deferred = 0;
  for (const report of rows) {
    if (!report.pendingAudit) continue;
    if (await flushProblemReportAudit(String(report._id), report.groupId, report.pendingAudit, { backoffOnFailure: true })) delivered++;
    else deferred++;
  }
  return { delivered, deferred };
}
