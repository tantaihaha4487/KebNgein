import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { StudentRecordModel, UserModel } from "@/lib/db/models";
import { claimOnboardingStudentRecord } from "@/lib/onboarding/claim-student-record";
import { clearCollections, connectTestDb, disconnectTestDb, TEST_GROUP_ID } from "../setup/test-db";

describe("onboarding student record claim", () => {
  before(connectTestDb);
  after(disconnectTestDb);
  beforeEach(() => clearCollections("users", "studentrecords"));

  const createUser = (googleId: string) =>
    UserModel.create({ googleId, email: `${googleId}@ubu.ac.th`, name: "fixture", status: "onboarding" });

  test("claims an available unlinked record", async () => {
    const user = await createUser("claim-available");
    const record = await StudentRecordModel.create({ groupId: TEST_GROUP_ID, studentId: "65123456789", fullName: "fixture" });
    const claimed = await claimOnboardingStudentRecord(String(record._id), user._id);
    assert.equal(claimed?.status, "linked");
    assert.equal(String(claimed?.linkedUserId), String(user._id));
  });

  test("a record disabled after the caller's read stays disabled and unclaimed", async () => {
    const user = await createUser("claim-disabled");
    const record = await StudentRecordModel.create({ groupId: TEST_GROUP_ID, studentId: "65123456789", fullName: "fixture" });
    // The route read the record while available; an admin disables it before the claim.
    await StudentRecordModel.updateOne({ _id: record._id }, { $set: { status: "disabled" } });
    const claimed = await claimOnboardingStudentRecord(String(record._id), user._id);
    assert.equal(claimed, null);
    const fresh = await StudentRecordModel.findById(record._id).lean();
    assert.equal(fresh?.status, "disabled");
    assert.equal(fresh?.linkedUserId ?? null, null);
  });

  test("a record linked to another user is not claimed", async () => {
    const [owner, other] = await Promise.all([createUser("claim-owner"), createUser("claim-other")]);
    const record = await StudentRecordModel.create({ groupId: TEST_GROUP_ID, studentId: "65123456789", fullName: "fixture", status: "linked", linkedUserId: owner._id });
    assert.equal(await claimOnboardingStudentRecord(String(record._id), other._id), null);
  });
});
