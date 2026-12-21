import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { Types } from "mongoose";
import { AuditLogModel } from "@/lib/db/models";
import { ProblemReportModel } from "@/lib/db/models/problem-report.model";
import { processProblemReportAudits, flushProblemReportAudit } from "@/lib/problem-reports/audit-outbox";
import { REPORT_REPLY_LIMIT } from "@/lib/problem-reports/contract";
import { createMemberReport, updateSystemReport } from "@/lib/problem-reports/service";
import { connectTestDb, disconnectTestDb, TEST_GROUP_ID } from "../setup/test-db";

const actor = { id: String(new Types.ObjectId()), email: "moderator@example.invalid" };
const member = { id: String(new Types.ObjectId()), groupId: String(TEST_GROUP_ID), email: "member@example.invalid" };
const fixture = () => ProblemReportModel.create({ userId: new Types.ObjectId(), groupId: TEST_GROUP_ID, category: "other", details: "Fixture report" });
const withAudit = (id: string) => ProblemReportModel.findById(id).select("+pendingAudit").lean();

before(async () => { await connectTestDb(); });
after(async () => { await disconnectTestDb(); });

test("member report creation writes a safe audit with the member and cohort", async () => {
  const details = "private report details must not reach the audit";
  const result = await createMemberReport(member, { category: "other", details });
  assert.ok("id" in result);
  const entry = await AuditLogModel.findOne({ entityId: result.id, action: "problem_report_created" }).lean();
  assert.ok(entry);
  assert.equal(entry.category, "admin");
  assert.equal(entry.entityType, "problem_report");
  assert.equal(String(entry.actorUserId), member.id);
  assert.equal(entry.actorEmail, member.email);
  assert.equal(String(entry.groupId), member.groupId);
  assert.deepEqual(entry.metadata, { reportCategory: "other", hasScreenshot: false });
  assert.ok(!JSON.stringify(entry.metadata).includes(details));
});

test("member report creation keeps its audit intent if central audit is unavailable", async (t) => {
  const audit = t.mock.method(AuditLogModel, "updateOne", async () => { throw new Error("fixture audit write failed"); });
  const result = await createMemberReport(member, { category: "payment", details: "do not store in audit" });
  assert.ok("id" in result);
  let report = await withAudit(result.id);
  assert.equal(report?.pendingAudit?.action, "problem_report_created");
  assert.equal(report?.pendingAudit?.actorEmail, member.email);
  assert.deepEqual(await processProblemReportAudits(), { delivered: 0, deferred: 1 });
  audit.mock.restore();
  await ProblemReportModel.updateOne({ _id: result.id }, { $set: { "pendingAudit.nextAttemptAt": new Date(0) } });
  assert.deepEqual(await processProblemReportAudits(), { delivered: 1, deferred: 0 });
  report = await withAudit(result.id);
  assert.equal(report?.pendingAudit, undefined);
  const entry = await AuditLogModel.findOne({ entityId: result.id, action: "problem_report_created" }).lean();
  assert.deepEqual(entry?.metadata, { reportCategory: "payment", hasScreenshot: false });
});

test("a committed reply succeeds while audit is down and the cron recovers the saved audit intent", async (t) => {
  const id = String((await fixture())._id);
  const audit = t.mock.method(AuditLogModel, "updateOne", async () => { throw new Error("fixture audit write failed"); });
  assert.equal(await updateSystemReport(actor, id, { status: "acknowledged", revision: 0, reply: "Fixture reply" }), "updated");
  let report = await withAudit(id);
  assert.equal(report?.status, "acknowledged");
  assert.equal(report.revision, 1);
  assert.equal(report.replies.length, 1);
  const pending = report.pendingAudit;
  assert.ok(pending);
  assert.equal(pending.sentReply, true);
  assert.equal(await AuditLogModel.countDocuments({ entityId: id }), 0);
  assert.equal(await updateSystemReport(actor, id, { status: "resolved", revision: 1 }), "audit_pending");
  assert.equal((await withAudit(id))?.revision, 1);
  assert.equal((await withAudit(id))?.pendingAudit?.nextAttemptAt.getTime(), pending.nextAttemptAt.getTime());
  assert.equal((await ProblemReportModel.findById(id).lean())?.pendingAudit, undefined);
  assert.deepEqual(await processProblemReportAudits(), { delivered: 0, deferred: 1 });
  assert.ok((await withAudit(id))!.pendingAudit!.nextAttemptAt > pending.nextAttemptAt);

  audit.mock.restore();
  await ProblemReportModel.updateOne({ _id: id }, { $set: { "pendingAudit.nextAttemptAt": new Date(0) } });
  assert.deepEqual(await processProblemReportAudits(), { delivered: 1, deferred: 0 });
  report = await withAudit(id);
  assert.equal(report?.pendingAudit, undefined);
  assert.equal(report?.replies.length, 1);
  const entry = await AuditLogModel.findById(pending.operationId).lean();
  assert.equal(entry?.createdAt.getTime(), pending.occurredAt.getTime());
  assert.deepEqual(entry?.metadata, { previousStatus: "new", status: "acknowledged", sentReply: true });
  assert.equal(await updateSystemReport(actor, id, { status: "acknowledged", revision: 0, reply: "Fixture reply" }), "conflict");
});

test("retry after the central write but before cleanup does not duplicate the audit", async (t) => {
  const id = String((await fixture())._id);
  const original = ProblemReportModel.updateOne.bind(ProblemReportModel);
  const cleanup = t.mock.method(ProblemReportModel, "updateOne", (...args: Parameters<typeof original>) => {
    if (args[1] && "$unset" in args[1] && args[1].$unset?.pendingAudit) throw new Error("fixture cleanup failed");
    return original(...args);
  });
  assert.equal(await updateSystemReport(actor, id, { status: "resolved", revision: 0 }), "updated");
  const report = await withAudit(id);
  assert.ok(report?.pendingAudit);
  assert.equal(await AuditLogModel.countDocuments({ entityId: id }), 1);
  cleanup.mock.restore();
  const [first, second] = await Promise.all([
    flushProblemReportAudit(id, report.groupId, report.pendingAudit),
    flushProblemReportAudit(id, report.groupId, report.pendingAudit),
  ]);
  assert.deepEqual([first, second], [true, true]);
  assert.equal((await withAudit(id))?.pendingAudit, undefined);
  assert.equal(await AuditLogModel.countDocuments({ entityId: id }), 1);
});

test("the reply limit is distinct from stale edits and does not block a status-only update", async () => {
  const id = String((await fixture())._id);
  await ProblemReportModel.updateOne({ _id: id }, {
    $set: { replies: Array.from({ length: REPORT_REPLY_LIMIT - 1 }, () => ({
      actorUserId: new Types.ObjectId(actor.id), text: "fixture", createdAt: new Date(),
    })) },
  });
  const contenders = await Promise.all([
    updateSystemReport(actor, id, { status: "acknowledged", revision: 0, reply: "last slot A" }),
    updateSystemReport(actor, id, { status: "acknowledged", revision: 0, reply: "last slot B" }),
  ]);
  assert.deepEqual(contenders.sort(), ["conflict", "updated"]);
  assert.equal(await updateSystemReport(actor, id, { status: "resolved", revision: 1, reply: "over limit" }), "reply_limit");
  assert.equal(await updateSystemReport(actor, id, { status: "resolved", revision: 1 }), "updated");
  const report = await withAudit(id);
  assert.equal(report?.status, "resolved");
  assert.equal(report?.replies.length, REPORT_REPLY_LIMIT);
});
