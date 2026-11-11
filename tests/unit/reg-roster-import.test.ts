import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { AuditLogModel, CohortGroupModel, StudentRecordModel } from "@/lib/db/models";
import { commitRegRosterImport, planRegRosterImport } from "@/lib/students/reg-roster-import";
import { parseRegRoster, type RegRosterRow } from "@/lib/validation/reg-roster";
import { buildRegRosterRtf } from "../helpers/reg-roster-fixture";
import { clearCollections, connectTestDb, disconnectTestDb, TEST_GROUP_ID } from "../setup/test-db";

const ACTOR = { id: "64b000000000000000000001", email: "super@ubu.ac.th" };

function rosterRows(students: Parameters<typeof buildRegRosterRtf>[0]): RegRosterRow[] {
  const parsed = parseRegRoster(buildRegRosterRtf(students));
  assert.equal(parsed.ok, true);
  return parsed.ok ? parsed.rows : [];
}

describe("REG roster import", () => {
  before(connectTestDb);
  after(disconnectTestDb);
  beforeEach(() => clearCollections("studentrecords", "auditlogs"));

  test("adds enrolled new students, skips existing and not-enrolled ones, and audits once", async () => {
    await StudentRecordModel.create({ groupId: TEST_GROUP_ID, studentId: "65114540017", fullName: "ชื่อเดิมในระบบ", nickname: "เดิม" });
    const rows = rosterRows([
      { studentId: "65114540017", fullName: "นายชื่อใหม่ จากเร็ก" },
      { studentId: "65114540020", fullName: "นางสาวใหม่ หนึ่ง" },
      { studentId: "65114540035", fullName: "นายใหม่ สอง", statusCode: "12" },
      { studentId: "65114540042", fullName: "นายลา ออก", statusCode: "60" },
      { studentId: "65114540051", fullName: "นายไม่มา รายงานตัว", statusCode: "70" },
    ]);

    const planned = await planRegRosterImport(rows);
    assert.equal(planned.ok, true);
    if (!planned.ok) return;
    assert.deepEqual(planned.plan.cohortCodes, ["65"]);
    assert.deepEqual(planned.plan.toCreate.map((row) => row.studentId), ["65114540020", "65114540035"]);
    assert.deepEqual(planned.plan.existing.map((row) => row.studentId), ["65114540017"]);
    assert.deepEqual(planned.plan.notEnrolled.map((row) => row.statusLabel), ["ลาออก", "ไม่มารายงานตัว"]);
    assert.equal(await StudentRecordModel.countDocuments(), 1, "planning writes nothing");

    const result = await commitRegRosterImport(planned.plan, ACTOR);
    assert.deepEqual(result, { created: 2, existing: 1, notEnrolled: 2 });

    const records = await StudentRecordModel.find().sort({ studentId: 1 }).lean();
    assert.deepEqual(records.map((record) => record.studentId), ["65114540017", "65114540020", "65114540035"]);
    assert.equal(records[0].fullName, "ชื่อเดิมในระบบ", "an existing record is left untouched");
    assert.equal(records[0].nickname, "เดิม");
    assert.equal(records[1].fullName, "นางสาวใหม่ หนึ่ง");
    assert.equal(records[1].status, "available");
    assert.equal(String(records[1].groupId), String(TEST_GROUP_ID));

    const audits = await AuditLogModel.find().lean();
    assert.equal(audits.length, 1);
    assert.equal(audits[0].action, "students_imported");
    assert.equal(String(audits[0].groupId), String(TEST_GROUP_ID));
    assert.deepEqual(audits[0].metadata, {
      source: "reg_roster",
      count: 2,
      cohortCodes: ["65"],
      skippedExisting: 1,
      skippedNotEnrolled: 2,
    });
  });

  test("importing the same file again adds nothing and writes no audit entry", async () => {
    const rows = rosterRows([{ studentId: "65114540020", fullName: "นางสาวใหม่ หนึ่ง" }]);
    const first = await planRegRosterImport(rows);
    assert.equal(first.ok, true);
    if (first.ok) await commitRegRosterImport(first.plan, ACTOR);

    const second = await planRegRosterImport(rows);
    assert.equal(second.ok, true);
    if (!second.ok) return;
    assert.equal(second.plan.toCreate.length, 0);
    assert.deepEqual(await commitRegRosterImport(second.plan, ACTOR), { created: 0, existing: 1, notEnrolled: 0 });
    assert.equal(await StudentRecordModel.countDocuments(), 1);
    assert.equal(await AuditLogModel.countDocuments(), 1);
  });

  test("a record created between preview and import counts as existing, not an error", async () => {
    const rows = rosterRows([
      { studentId: "65114540020", fullName: "นางสาวใหม่ หนึ่ง" },
      { studentId: "65114540035", fullName: "นายใหม่ สอง" },
    ]);
    const planned = await planRegRosterImport(rows);
    assert.equal(planned.ok, true);
    if (!planned.ok) return;
    await StudentRecordModel.create({ groupId: TEST_GROUP_ID, studentId: "65114540020", fullName: "เพิ่มด้วยมือ" });

    assert.deepEqual(await commitRegRosterImport(planned.plan, ACTOR), { created: 1, existing: 1, notEnrolled: 0 });
    assert.equal((await StudentRecordModel.findOne({ studentId: "65114540020" }).lean())?.fullName, "เพิ่มด้วยมือ");
    assert.equal(await StudentRecordModel.countDocuments(), 2);
  });

  test("rejects the whole file when an enrolled student's cohort does not exist", async () => {
    const rows = rosterRows([
      { studentId: "65114540020", fullName: "นางสาวรุ่นมี อยู่" },
      { studentId: "71114540020", fullName: "นายรุ่นไม่มี อยู่" },
    ]);
    const planned = await planRegRosterImport(rows);
    assert.equal(planned.ok, false);
    if (!planned.ok) assert.match(planned.errors[0].message, /รุ่น 71/);
    assert.equal(await StudentRecordModel.countDocuments(), 0);
    assert.equal(await CohortGroupModel.countDocuments({ cohortCode: "71" }), 0);
  });

  test("a not-enrolled student from a missing cohort does not block the file", async () => {
    const rows = rosterRows([
      { studentId: "65114540020", fullName: "นางสาวรุ่นมี อยู่" },
      { studentId: "71114540020", fullName: "นายลา ออก", statusCode: "60" },
    ]);
    const planned = await planRegRosterImport(rows);
    assert.equal(planned.ok, true);
    if (planned.ok) assert.equal(planned.plan.toCreate.length, 1);
  });
});
