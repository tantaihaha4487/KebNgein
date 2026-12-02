import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { Types } from "mongoose";
import { ProblemReportModel } from "@/lib/db/models/problem-report.model";
import { REPORT_LIFETIME_LIMIT } from "@/lib/problem-reports/contract";
import {
  REPORT_SCREENSHOT_LIFETIME_MAX_BYTES,
  REPORT_SCREENSHOT_MAX_BYTES,
} from "@/lib/problem-reports/screenshot-contract";
import { createMemberReport, getMemberReportUsage } from "@/lib/problem-reports/service";
import { connectTestDb, disconnectTestDb, TEST_GROUP_ID } from "../setup/test-db";

const report = { category: "other", details: "Fixture report" } as const;

function member() {
  return { id: String(new Types.ObjectId()), groupId: String(TEST_GROUP_ID) };
}

before(async () => { await connectTestDb(); });
after(async () => { await disconnectTestDb(); });

test("the last report slot counts earlier history and admits only one concurrent write", async () => {
  const user = member();
  const formerGroup = new Types.ObjectId();
  await ProblemReportModel.insertMany(Array.from({ length: REPORT_LIFETIME_LIMIT - 1 }, () => ({
    ...report,
    userId: user.id,
    groupId: formerGroup,
    status: "resolved",
  })));

  const results = await Promise.all([createMemberReport(user, report), createMemberReport(user, report)]);
  assert.equal(results.filter((result) => "id" in result).length, 1);
  assert.deepEqual(results.find((result) => "error" in result), { error: "reportQuota" });
  assert.equal(await ProblemReportModel.countDocuments({ userId: user.id }), REPORT_LIFETIME_LIMIT);
  const usage = await getMemberReportUsage(user.id);
  assert.equal(usage.reportCount, REPORT_LIFETIME_LIMIT);
  assert.equal(usage.screenshotBytes, 0);
  assert.ok("id" in await createMemberReport(member(), report));
});

test("screenshot bytes count across reports and text reports still fit a full attachment budget", async () => {
  const user = member();
  const remainingBytes = 64;
  const priorAttachments = REPORT_SCREENSHOT_LIFETIME_MAX_BYTES / REPORT_SCREENSHOT_MAX_BYTES;
  await ProblemReportModel.insertMany(Array.from({ length: priorAttachments }, (_, index) => ({
    ...report,
    userId: user.id,
    groupId: user.groupId,
    hasScreenshot: true,
    screenshotBytes: Buffer.alloc(REPORT_SCREENSHOT_MAX_BYTES - (index === 0 ? remainingBytes : 0)),
  })));

  const payload = Buffer.alloc(remainingBytes);
  const results = await Promise.all([
    createMemberReport(user, report, payload),
    createMemberReport(user, report, payload),
  ]);
  assert.equal(results.filter((result) => "id" in result).length, 1);
  assert.deepEqual(results.find((result) => "error" in result), { error: "screenshotQuota" });

  const textResult = await createMemberReport(user, report);
  assert.ok("id" in textResult);
  const usage = await getMemberReportUsage(user.id);
  assert.equal(usage.reportCount, priorAttachments + 2);
  assert.equal(usage.screenshotBytes, REPORT_SCREENSHOT_LIFETIME_MAX_BYTES);
  const stored = await ProblemReportModel.findById(textResult.id).lean();
  assert.equal(stored?.hasScreenshot, false);
  assert.equal(stored?.creationQuota, undefined);
});
