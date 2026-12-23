import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import { REPORT_CATEGORIES, REPORT_STATUSES } from "@/lib/problem-reports/contract";

const replySchema = new Schema({
  actorUserId: { type: Schema.Types.ObjectId, required: true },
  // Missing on older replies, which were all written by Super Admins.
  authorRole: { type: String, enum: ["member", "admin"] as const },
  text: { type: String, required: true, maxlength: 1000 },
  createdAt: { type: Date, required: true },
}, { _id: false });

const pendingAuditSchema = new Schema({
  operationId: { type: Schema.Types.ObjectId, required: true },
  // Older pending entries predate an action discriminator and are interpreted as updates.
  action: { type: String, enum: ["problem_report_created", "problem_report_updated"] as const },
  actorUserId: { type: Schema.Types.ObjectId, required: true },
  actorEmail: { type: String, default: "" },
  previousStatus: { type: String, enum: REPORT_STATUSES },
  status: { type: String, enum: REPORT_STATUSES },
  sentReply: { type: Boolean },
  reportCategory: { type: String, enum: REPORT_CATEGORIES },
  hasScreenshot: { type: Boolean },
  occurredAt: { type: Date, required: true },
  nextAttemptAt: { type: Date, required: true },
}, { _id: false });

const creationQuotaSchema = new Schema({
  reportCount: { type: Number, required: true },
  screenshotBytes: { type: Number, required: true },
}, { _id: false });

export const PROBLEM_REPORT_QUOTA_KEYS = { userId: 1, "creationQuota.reportCount": 1 } as const;
export const PROBLEM_REPORT_QUOTA_INDEX = {
  name: "unique_problem_report_quota_ordinal",
  unique: true,
  partialFilterExpression: { "creationQuota.reportCount": { $exists: true } },
};

const problemReportSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  groupId: { type: Schema.Types.ObjectId, ref: "CohortGroup", required: true },
  paymentId: { type: Schema.Types.ObjectId, ref: "Payment", default: null },
  hasScreenshot: { type: Boolean, default: false },
  // One bounded raster fits inside the document and commits atomically with the report.
  screenshotBytes: { type: Buffer, select: false },
  creationQuota: { type: creationQuotaSchema, select: false },
  category: { type: String, enum: REPORT_CATEGORIES, required: true },
  details: { type: String, required: true, maxlength: 2000 },
  status: { type: String, enum: REPORT_STATUSES, default: "new", required: true },
  revision: { type: Number, default: 0, required: true },
  replies: { type: [replySchema], default: [] },
  pendingAudit: { type: pendingAuditSchema, default: undefined, select: false },
}, { timestamps: true });

problemReportSchema.index({ userId: 1, createdAt: -1, _id: -1 });
problemReportSchema.index(PROBLEM_REPORT_QUOTA_KEYS, PROBLEM_REPORT_QUOTA_INDEX);
problemReportSchema.index({ status: 1, createdAt: -1, _id: -1 });
problemReportSchema.index({ groupId: 1, createdAt: -1, _id: -1 });
problemReportSchema.index({ createdAt: -1, _id: -1 });

problemReportSchema.index(
  { "pendingAudit.nextAttemptAt": 1, _id: 1 },
  { partialFilterExpression: { "pendingAudit.nextAttemptAt": { $exists: true } } },
);

export type ProblemReportDoc = InferSchemaType<typeof problemReportSchema>;
export const ProblemReportModel: Model<ProblemReportDoc> =
  (models.ProblemReport as Model<ProblemReportDoc>) || model<ProblemReportDoc>("ProblemReport", problemReportSchema);
