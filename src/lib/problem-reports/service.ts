import { cache } from "react";
import { Types } from "mongoose";
import type { Session } from "next-auth";
import type { z } from "zod";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel } from "@/lib/db/models";
import { ProblemReportModel } from "@/lib/db/models/problem-report.model";
import { writeAuditLog } from "@/lib/audit/log";
import {
  REPORT_OPEN_STATUSES, REPORTS_PER_PAGE,
  type ReportFilter, type ReportStatus, type ReportCounts,
} from "./contract";
import { reportId, type createReportInput, type updateReportInput } from "./input";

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

export async function createMemberReport(user: Member, input: z.infer<typeof createReportInput>) {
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

export function listSystemReports(filter: ReportFilter, page: number) {
  return listReports(filter === "all" ? {} : {
    status: filter === "open" ? { $in: REPORT_OPEN_STATUSES } : filter,
  }, page);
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
  const current = await ProblemReportModel.findById(id, { status: 1, groupId: 1, revision: 1 }).lean();
  if (!current) return "missing";
  if (current.revision !== input.revision) return "conflict";
  if (current.status === input.status && !input.reply) return "noop";

  const result = await ProblemReportModel.updateOne(
    { _id: id, revision: input.revision, ...(input.reply ? { "replies.99": { $exists: false } } : {}) },
    {
      $set: { status: input.status },
      $inc: { revision: 1 },
      ...(input.reply ? { $push: { replies: { actorUserId: actor.id, text: input.reply, createdAt: new Date() } } } : {}),
    },
    { runValidators: true },
  );
  if (!result.modifiedCount) return "conflict";
  await writeAuditLog({
    actorUserId: actor.id, actorEmail: actor.email ?? "",
    category: "admin", action: "problem_report_updated", entityType: "problem_report", entityId: id,
    groupId: current.groupId,
    metadata: { previousStatus: current.status, status: input.status, sentReply: Boolean(input.reply) },
  });
  return "updated";
}
