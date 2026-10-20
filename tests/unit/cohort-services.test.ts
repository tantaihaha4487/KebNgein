import assert from "node:assert/strict";
import test, { after, before, beforeEach } from "node:test";
import mongoose from "mongoose";
import {
  BillingCycleModel,
  CohortGroupModel,
  CollectionModel,
  StudentRecordModel,
  UserModel,
  DEFAULT_EMAIL_BODY,
  LEGACY_DEFAULT_EMAIL_BODIES,
} from "@/lib/db/models";
import { getEligibleMembers } from "@/lib/billing/collection-snapshot";
import { runDueCycles } from "@/lib/billing/run-due-cycles";
import { getCohortSettings } from "@/lib/cohorts";
import { clearCollections, connectTestDb, disconnectTestDb, TEST_GROUP_ID } from "../setup/test-db";

before(connectTestDb);
after(disconnectTestDb);
beforeEach(() => clearCollections("users", "studentrecords", "billingcycles", "collections", "appsettings"));

test("collection snapshots include only active linked members from the requested cohort", async () => {
  const other = await CohortGroupModel.create({ cohortCode: "66" });
  const ownRecord = await StudentRecordModel.create({ groupId: TEST_GROUP_ID, studentId: "65000000001", fullName: "รุ่น 65" });
  const otherRecord = await StudentRecordModel.create({ groupId: other._id, studentId: "66000000001", fullName: "รุ่น 66" });
  await UserModel.create({
    groupId: TEST_GROUP_ID,
    googleId: "snapshot-65",
    email: "snapshot-65@ubu.ac.th",
    name: "รุ่น 65",
    status: "active",
    studentRecordId: ownRecord._id,
  });
  await UserModel.create({
    groupId: other._id,
    googleId: "snapshot-66",
    email: "snapshot-66@ubu.ac.th",
    name: "รุ่น 66",
    status: "active",
    studentRecordId: otherRecord._id,
  });

  const members = await getEligibleMembers(String(TEST_GROUP_ID));
  assert.equal(members.length, 1);
  assert.equal(members[0].studentId, ownRecord.studentId);
});

test("due-cycle processing skips cycles owned by archived cohorts", async () => {
  const archived = await CohortGroupModel.create({ cohortCode: "67", status: "archived" });
  const past = new Date(Date.now() - 60_000);
  const cycle = await BillingCycleModel.create({
    groupId: archived._id,
    name: "รอบรุ่นเก่า",
    collectionTitleTemplate: "เก็บเงิน",
    amountSatang: 1000,
    intervalDays: 30,
    startDate: past,
    nextRunAt: past,
    createdBy: new mongoose.Types.ObjectId(),
  });

  const result = await runDueCycles(null);
  assert.equal(result.cyclesEvaluated, 0);
  assert.equal(await CollectionModel.countDocuments({ groupId: archived._id }), 0);
  assert.equal((await BillingCycleModel.findById(cycle._id).lean())?.nextRunAt.toISOString(), past.toISOString());
});

test("cohort settings upgrade untouched legacy email bodies and preserve custom text", async () => {
  const legacy = await CohortGroupModel.create({ cohortCode: "68", settings: { emailTemplateBody: LEGACY_DEFAULT_EMAIL_BODIES[0] } });
  const custom = await CohortGroupModel.create({ cohortCode: "69", settings: { emailTemplateBody: "ข้อความที่ผู้ดูแลแก้เอง" } });

  assert.equal((await getCohortSettings(legacy._id)).emailTemplateBody, DEFAULT_EMAIL_BODY);
  assert.equal((await getCohortSettings(custom._id)).emailTemplateBody, "ข้อความที่ผู้ดูแลแก้เอง");
});
