import { cache } from "react";
import { Types } from "mongoose";
import type { Session } from "next-auth";
import type { z } from "zod";
import { dbConnect } from "@/lib/db/connect";
import { isDuplicateKeyError } from "@/lib/db/duplicate-key-error";
import { CohortGroupModel, CollectionModel, PaymentModel } from "@/lib/db/models";
import {
  ProblemReportModel,
} from "@/lib/db/models/problem-report.model";
import { flushProblemReportAudit } from "./audit-outbox";
import {
  REPORT_LIFETIME_LIMIT, REPORT_OPEN_STATUSES, REPORT_REPLY_LIMIT, REPORTS_PER_PAGE,
  type ReportStatus, type ReportCounts,
} from "./contract";
import { reportId, type createReportInput, type updateReportInput } from "./input";
import { REPORT_SCREENSHOT_LIFETIME_MAX_BYTES } from "./screenshot-contract";
import { verifyProblemReportQuotaIndex } from "./quota-index";
import { reportIdFromReference, type SystemReportFilters } from "./system-filters";

type Member = Pick<Session["user"], "id" | "groupId" | "email">;
type MemberReportUsage = { reportCount: number; screenshotBytes: number };
type CreateMemberReportResult =
  | { id: string }
  | { error: "reportQuota" | "screenshotQuota" | "noPaymentAvailable" | "reportUnavailable" };

let quotaIndexReady: Promise<void> | undefined;

export async function getMemberReportUsage(userId: string): Promise<MemberReportUsage> {
  await dbConnect();
  // The latest numbered report contains the cumulative usage after its insert.
  const latest = await ProblemReportModel.findOne(
    { userId, "creationQuota.reportCount": { $exists: true } },
    { _id: 0, creationQuota: 1 },
  ).sort({ "creationQuota.reportCount": -1 }).lean();
  if (latest?.creationQuota) return latest.creationQuota;

  // Include existing history on the first numbered insert, including closed
  // reports and reports created before a cohort move.
  const [existing] = await ProblemReportModel.aggregate<MemberReportUsage>([
    { $match: { userId: new Types.ObjectId(userId), creationQuota: { $exists: false } } },
    {
      $group: {
        _id: null,
        reportCount: { $sum: 1 },
        screenshotBytes: { $sum: { $binarySize: { $ifNull: ["$screenshotBytes", null] } } },
      },
    },
  ]);
  return existing ?? { reportCount: 0, screenshotBytes: 0 };
}

async function getPaymentTitle(collectionId: Types.ObjectId, groupId: string | Types.ObjectId) {
  const collection = await CollectionModel.findOne({ _id: collectionId, groupId }, { title: 1 }).lean();
  return collection?.title ?? null;
}

export async function listOwnReportPayments(user: Member) {
  if (!user.groupId) return [];
  await dbConnect();
  const payments = await PaymentModel.find({ groupId: user.groupId, userId: user.id }, { collectionId: 1 })
    .sort({ createdAt: -1, _id: -1 }).lean();
  const collections = await CollectionModel.find({
    groupId: user.groupId, _id: { $in: payments.map((payment) => payment.collectionId) },
  }, { title: 1 }).lean();
  const titles = new Map(collections.map((row) => [String(row._id), row.title]));
  return payments.flatMap((payment) => {
    const title = titles.get(String(payment.collectionId));
    return title ? [{ id: String(payment._id), title }] : [];
  });
}

export async function createMemberReport(
  user: Member,
  input: z.infer<typeof createReportInput>,
  screenshotBytes?: Buffer,
): Promise<CreateMemberReportResult> {
  if (!user.groupId) return { error: "noPaymentAvailable" };
  await dbConnect();
  if (input.paymentId) {
    const linkedPayment = await PaymentModel.exists({
      _id: input.paymentId, groupId: user.groupId, userId: user.id,
    });
    if (!linkedPayment) return { error: "noPaymentAvailable" };
  }
  // The required unique index is provisioned before deploy. Never write an
  // unguarded quota ordinal or require index creation from the request.
  quotaIndexReady ??= verifyProblemReportQuotaIndex().catch((error) => {
    quotaIndexReady = undefined;
    throw error;
  });
  try {
    await quotaIndexReady;
  } catch {
    console.error("Problem report quota index missing or unverified");
    return { error: "reportUnavailable" };
  }

  // A unique ordinal makes the report and its budget update one insert.
  for (let attempt = 0; attempt < 5; attempt++) {
    const usage = await getMemberReportUsage(user.id);
    const reportCount = usage.reportCount + 1;
    const attachmentBytes = usage.screenshotBytes + (screenshotBytes?.byteLength ?? 0);
    if (reportCount > REPORT_LIFETIME_LIMIT) return { error: "reportQuota" };
    if (screenshotBytes && attachmentBytes > REPORT_SCREENSHOT_LIFETIME_MAX_BYTES) {
      return { error: "screenshotQuota" };
    }
    try {
      const report = await ProblemReportModel.create({
        userId: user.id,
        groupId: user.groupId,
        paymentId: input.paymentId,
        category: input.category,
        details: input.details,
        ...(screenshotBytes ? { hasScreenshot: true, screenshotBytes } : {}),
        creationQuota: { reportCount, screenshotBytes: attachmentBytes },
        // Persist the audit intent with the report so a temporary central-audit
        // outage cannot silently lose the creation event.
        pendingAudit: {
          operationId: new Types.ObjectId(),
          action: "problem_report_created",
          actorUserId: new Types.ObjectId(user.id),
          actorEmail: user.email ?? "",
          reportCategory: input.category,
          hasScreenshot: Boolean(screenshotBytes),
          occurredAt: new Date(),
          nextAttemptAt: new Date(),
        },
      });
      // The durable intent remains on the report if the central write fails.
      // The scheduled audit processor retries it without affecting member success.
      if (report.pendingAudit) {
        await flushProblemReportAudit(String(report._id), report.groupId, report.pendingAudit);
      }
      return { id: String(report._id) };
    } catch (error) {
      const duplicate = error as { keyPattern?: Record<string, number> };
      if (!isDuplicateKeyError(error) || duplicate.keyPattern?.["creationQuota.reportCount"] !== 1) throw error;
    }
  }
  return { error: "reportUnavailable" };
}

const listFields = {
  status: 1, category: 1, createdAt: 1, updatedAt: 1, groupId: 1,
  latestReply: { $arrayElemAt: ["$replies.text", -1] },
};

async function listReports(filter: object, page: number) {
  await dbConnect();
  const rows = await ProblemReportModel.find(filter, listFields)
    .sort({ createdAt: -1, _id: -1 }).skip((page - 1) * REPORTS_PER_PAGE).limit(REPORTS_PER_PAGE + 1)
    .lean<Array<{ _id: Types.ObjectId; category: "payment" | "account" | "other"; status: ReportStatus; createdAt: Date; groupId: Types.ObjectId; latestReply?: string }>>();
  return { rows: rows.slice(0, REPORTS_PER_PAGE), hasNext: rows.length > REPORTS_PER_PAGE };
}

export function listMemberReports(user: Member, page: number) {
  // Reports belong to the member's identity, including history from before a cohort move.
  // Payment visibility still requires their current cohort and ownership separately.
  return listReports({ userId: user.id }, page);
}

export async function listSystemReports(filters: SystemReportFilters, page: number) {
  await dbConnect();
  // Include archived cohorts so their historical reports can still be found.
  const cohorts = await CohortGroupModel.find({}, { cohortCode: 1, nickname: 1 }).sort({ cohortCode: 1 }).lean();
  const groupId = cohorts.find((cohort) => cohort.cohortCode === filters.cohort)?._id;
  const id = reportIdFromReference(filters.reference);
  if ((filters.cohort && !groupId) || (filters.reference && !id)) {
    return { rows: [], hasNext: false, cohorts };
  }
  const { status } = filters;
  const result = await listReports({
    ...(status !== "all" ? { status: status === "open" ? { $in: REPORT_OPEN_STATUSES } : status } : {}),
    ...(groupId ? { groupId } : {}),
    ...(id ? { _id: id } : {}),
  }, page);
  return { ...result, cohorts };
}

export async function getMemberReport(user: Member, id: string) {
  if (!reportId.safeParse(id).success) return null;
  await dbConnect();
  return ProblemReportModel.findOne({ _id: id, userId: user.id }).lean();
}

export async function getSystemReport(id: string) {
  if (!reportId.safeParse(id).success) return null;
  await dbConnect();
  return ProblemReportModel.findById(id).lean();
}

export async function getReportPayment(report: NonNullable<Awaited<ReturnType<typeof getSystemReport>>>, user?: Member) {
  if (!report.paymentId || (user && (String(report.groupId) !== user.groupId || String(report.userId) !== user.id))) return null;
  const payment = await PaymentModel.findOne({
    _id: report.paymentId, groupId: report.groupId, userId: report.userId,
  }, { collectionId: 1 }).lean();
  if (!payment) return null;
  const title = await getPaymentTitle(payment.collectionId, report.groupId);
  return title ? { id: String(payment._id), title } : null;
}

export const getReportCounts = cache(async (): Promise<ReportCounts> => {
  await dbConnect();
  const rows = await ProblemReportModel.aggregate<{ _id: (typeof REPORT_OPEN_STATUSES)[number]; count: number }>([
    { $match: { status: { $in: REPORT_OPEN_STATUSES } } },
    { $group: { _id: "$status", count: { $sum: 1 } } },
  ]);
  const counts = { new: 0, acknowledged: 0, in_progress: 0, open: 0 };
  for (const { _id, count } of rows) {
    counts[_id] = count;
    counts.open += count;
  }
  return counts;
});

export async function updateSystemReport(
  actor: Pick<Session["user"], "id" | "email">,
  id: string,
  input: z.infer<typeof updateReportInput>,
) {
  if (!reportId.safeParse(id).success) return "missing";
  await dbConnect();
  const current = await ProblemReportModel.findById(id, { status: 1, groupId: 1, revision: 1 })
    .select("+pendingAudit").lean();
  if (!current) return "missing";
  if (current.revision !== input.revision) return "conflict";
  if (current.status === input.status && !input.reply) return "noop";
  const replySlot = `replies.${REPORT_REPLY_LIMIT - 1}`;
  if (input.reply && await ProblemReportModel.exists({ _id: id, revision: input.revision, [replySlot]: { $exists: true } })) {
    return "reply_limit";
  }

  // The report and its audit intent become durable in the same document write.
  // Keep at most one pending intent per report; never overwrite undelivered history.
  if (current.pendingAudit) {
    const delivered = await flushProblemReportAudit(id, current.groupId, current.pendingAudit);
    if (!delivered) return "audit_pending";
  }
  const occurredAt = new Date();
  const pendingAudit = {
    operationId: new Types.ObjectId(),
    actorUserId: new Types.ObjectId(actor.id),
    actorEmail: actor.email ?? "",
    previousStatus: current.status,
    status: input.status,
    sentReply: Boolean(input.reply),
    occurredAt,
    nextAttemptAt: occurredAt,
  };
  const result = await ProblemReportModel.updateOne(
    { _id: id, revision: input.revision, pendingAudit: { $exists: false },
      ...(input.reply ? { [replySlot]: { $exists: false } } : {}) },
    {
      $set: { status: input.status, pendingAudit },
      $inc: { revision: 1 },
      ...(input.reply ? { $push: { replies: { actorUserId: actor.id, authorRole: "admin", text: input.reply, createdAt: occurredAt } } } : {}),
    },
    { runValidators: true },
  );
  if (!result.modifiedCount) {
    const latest = await ProblemReportModel.findById(id, { revision: 1 }).select("+pendingAudit").lean();
    if (!latest) return "missing";
    if (latest.revision !== input.revision) return "conflict";
    if (latest.pendingAudit) return "audit_pending";
    if (input.reply && await ProblemReportModel.exists({ _id: id, revision: input.revision, [replySlot]: { $exists: true } })) {
      return "reply_limit";
    }
    return "conflict";
  }
  // A delivery failure must not turn a committed moderation action into a failed save.
  await flushProblemReportAudit(id, current.groupId, pendingAudit);
  return "updated";
}
