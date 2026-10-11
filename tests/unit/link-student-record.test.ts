import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { StudentRecordModel, UserModel } from "@/lib/db/models";
import { linkStudentRecord } from "@/lib/onboarding/link-student-record";
import { clearCollections, connectTestDb, disconnectTestDb } from "../setup/test-db";

describe("exclusive roster link ownership", () => {
  before(connectTestDb);
  after(disconnectTestDb);
  beforeEach(() => clearCollections("users", "studentrecords"));

  test("overlapping same-user requests cannot release the successful record", async () => {
    const user = await UserModel.create({ googleId: "link-fixture", email: "link@ubu.ac.th", name: "fixture", role: "admin", status: "active" });
    const record = await StudentRecordModel.create({ studentId: "65123456789", fullName: "fixture" });
    const results = await Promise.all(Array.from({ length: 6 }, () => linkStudentRecord(String(user._id), String(record._id))));
    assert.equal(results.filter(result => result.ok).length, 1);
    const [freshUser, freshRecord] = await Promise.all([UserModel.findById(user._id).lean(), StudentRecordModel.findById(record._id).lean()]);
    assert.equal(String(freshUser?.studentRecordId), String(record._id));
    assert.equal(String(freshRecord?.linkedUserId), String(user._id));
    assert.equal(freshRecord?.status, "linked");
  });

  test("two different roster claims leave only the user's winning link", async () => {
    const user = await UserModel.create({ googleId: "multi-link-fixture", email: "multi-link@ubu.ac.th", name: "fixture", role: "admin", status: "active" });
    const records = await StudentRecordModel.create([{ studentId: "65123456789", fullName: "one" }, { studentId: "65123456780", fullName: "two" }]);
    const results = await Promise.all(records.map(record => linkStudentRecord(String(user._id), String(record._id))));
    assert.equal(results.filter(result => result.ok).length, 1);
    const freshUser = await UserModel.findById(user._id).lean();
    const linked = await StudentRecordModel.find({ linkedUserId: user._id }).lean();
    assert.equal(linked.length, 1);
    assert.equal(String(linked[0]._id), String(freshUser?.studentRecordId));
  });
});
