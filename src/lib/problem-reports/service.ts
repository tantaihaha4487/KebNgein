import { cache } from "react";
import { Types } from "mongoose";
import type { Session } from "next-auth";
import type { z } from "zod";
import { dbConnect } from "@/lib/db/connect";
import { CohortGroupModel, CollectionModel, PaymentModel } from "@/lib/db/models";
import { ProblemReportModel } from "@/lib/db/models/problem-report.model";
import { flushProblemReportAudit } from "./audit-outbox";
import {
  REPORT_OPEN_STATUSES, REPORT_REPLY_LIMIT, REPORTS_PER_PAGE,
  type ReportStatus, type ReportCounts,
} from "./contract";
import { reportId, type createReportInput, type updateReportInput } from "./input";
import { reportIdFromReference, type SystemReportFilters } from "./system-filters";

type Member = Pick<Session["user"], "id" | "groupId">;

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

export async function createMemberReport(user: Member, input: z.infer<typeof createReportInput>, screenshotBytes?: Buffer) {
  if (!user.groupId) return null;
  await dbConnect();
  if (input.paymentId) {
    const linkedPayment = await PaymentModel.exists({
      _id: input.paymentId, groupId: user.groupId, userId: user.id,
    });
    if (!linkedPayment) return null;
  }
  const report = await ProblemReportModel.create({
    userId: user.id,
    groupId: user.groupId,
    paymentId: input.paymentId,
    category: input.category,
    details: input.details,
    ...(screenshotBytes ? { hasScreenshot: true, screenshotBytes } : {}),
  });
  return String(report._id);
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
