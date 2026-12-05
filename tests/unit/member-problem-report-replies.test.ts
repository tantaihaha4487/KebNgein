import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Types } from "mongoose";
import { ProblemReportModel } from "@/lib/db/models/problem-report.model";
import { REPORT_OPEN_STATUSES, REPORT_REPLY_LIMIT, type ReportStatus } from "@/lib/problem-reports/contract";
import { addMemberReportReply } from "@/lib/problem-reports/member-replies";
import { getMemberReport, getSystemReport, updateSystemReport } from "@/lib/problem-reports/service";
import { connectTestDb, disconnectTestDb, TEST_GROUP_ID } from "../setup/test-db";

const owner = { id: String(new Types.ObjectId()), groupId: String(TEST_GROUP_ID) };
const other = { id: String(new Types.ObjectId()), groupId: owner.groupId };
const admin = { id: String(new Types.ObjectId()), email: "sample@example.invalid" };

async function fixture(status: ReportStatus) {
  const report = await ProblemReportModel.create({
    userId: owner.id, groupId: TEST_GROUP_ID, category: "other", details: "Fixture report", status,
  });
  return String(report._id);
}

before(async () => { await connectTestDb(); });
after(async () => { await disconnectTestDb(); });

test("the active owner can reply in each open status without creating or reopening a report", async () => {
  for (const status of REPORT_OPEN_STATUSES) {
    const id = await fixture(status);
    assert.equal(await addMemberReportReply(owner, id, { reply: "Member detail" }), "updated");
    const member = await getMemberReport(owner, id);
    const system = await getSystemReport(id);
    assert.equal(member?.status, status);
    assert.equal(member?.revision, 1);
    assert.equal(member?.replies[0].authorRole, "member");
    assert.equal(String(member?.replies[0].actorUserId), owner.id);
    assert.equal(system?.replies[0].text, "Member detail");
    assert.ok(system?.replies[0].createdAt instanceof Date);

    assert.equal(await updateSystemReport(admin, id, { status: "resolved", revision: 0 }), "conflict");
    assert.equal(await updateSystemReport(admin, id, { status, revision: 1, reply: "Admin reply" }), "updated");
    const replies = (await getSystemReport(id))!.replies;
    assert.deepEqual(replies.map((reply) => [reply.authorRole, reply.text]), [
      ["member", "Member detail"], ["admin", "Admin reply"],
    ]);
  }
});

test("other members cannot read or add replies; the owner cannot reply when resolved", async () => {
  const openId = await fixture("in_progress");
  const closedId = await fixture("resolved");
  for (const id of [openId, closedId]) {
    assert.equal(await getMemberReport(other, id), null);
    assert.equal(await addMemberReportReply(other, id, { reply: "Other member" }), "missing");
  }
  assert.equal(await addMemberReportReply(owner, "invalid", { reply: "Owner" }), "missing");
  assert.equal(await addMemberReportReply(owner, closedId, { reply: "Owner" }), "closed");
  const report = await getMemberReport(owner, closedId);
  assert.equal(report?.status, "resolved");
  assert.equal(report?.revision, 0);
  assert.equal(report?.replies.length, 0);
});

test("simultaneous replies cannot exceed the existing thread limit", async () => {
  const id = await fixture("new");
  await ProblemReportModel.updateOne({ _id: id }, {
    $set: { replies: Array.from({ length: REPORT_REPLY_LIMIT - 1 }, () => ({
      actorUserId: admin.id, text: "Legacy admin reply", createdAt: new Date(),
    })) },
  });
  const results = await Promise.all([
    addMemberReportReply(owner, id, { reply: "A" }),
    addMemberReportReply(owner, id, { reply: "B" }),
  ]);
  assert.deepEqual(results.sort(), ["reply_limit", "updated"]);
  const report = await getMemberReport(owner, id);
  assert.equal(report?.replies.length, REPORT_REPLY_LIMIT);
  assert.equal(report?.replies[0].authorRole, undefined);
  assert.equal(report?.replies.at(-1)?.authorRole, "member");
  assert.equal(report?.revision, 1);
});
