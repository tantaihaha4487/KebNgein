import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { clearCollections, connectTestDb, disconnectTestDb, TEST_GROUP_ID } from "../setup/test-db";
import {
  BillingCycleModel,
  CollectionModel,
  NotificationJobModel,
  PaymentModel,
  StudentRecordModel,
  UserModel,
} from "@/lib/db/models";
import {
  buildCycleRunKey,
  runDueCycles,
} from "@/lib/billing/run-due-cycles";
import { createDeadline } from "@/lib/runtime/deadline";

describe("runDueCycles resumes incomplete recurring collections", () => {
  before(async () => {
    await connectTestDb();
    await Promise.all([
      CollectionModel.syncIndexes(),
      PaymentModel.syncIndexes(),
      NotificationJobModel.syncIndexes(),
    ]);
  });
  after(disconnectTestDb);
  beforeEach(() =>
    clearCollections(
      "billingcycles",
      "collections",
      "payments",
      "notificationjobs",
      "users",
      "studentrecords",
      "memberbalanceledgers",
      "auditlogs",
      "appsettings"
    )
  );

  async function seedFixture({ deleteLastUser = false } = {}) {
    const members = [];
    for (let index = 0; index < 3; index++) {
      const studentRecord = await StudentRecordModel.create({
        groupId: TEST_GROUP_ID,
        studentId: `6600000010${index}`,
        fullName: `สมาชิก ${index}`,
        status: "linked",
      });
      const user = await UserModel.create({
        groupId: TEST_GROUP_ID,
        googleId: `resume-google-${index}`,
        email: `resume-${index}@ubu.ac.th`,
        name: `สมาชิก ${index}`,
        status: "active",
        studentRecordId: studentRecord._id,
      });
      members.push({ user, studentRecord });
    }

    const windowStart = new Date(Date.now() - 60_000);
    const cycle = await BillingCycleModel.create({
      groupId: TEST_GROUP_ID,
      name: "รอบทดสอบ",
      collectionTitleTemplate: "ค่ากิจกรรม {date}",
      amountSatang: 10000,
      intervalDays: 30,
      startDate: windowStart,
      dueInDays: 3,
      active: true,
      nextRunAt: windowStart,
      createdBy: members[0].user._id,
    });
    const collection = await CollectionModel.create({
      groupId: TEST_GROUP_ID,
      type: "recurring",
      billingCycleId: cycle._id,
      cycleRunKey: buildCycleRunKey(cycle._id, windowStart),
      title: "ค่ากิจกรรม",
      amountPerMemberSatang: 10000,
      dueDate: new Date(windowStart.getTime() + 3 * 86_400_000),
      status: "active",
      memberSnapshot: members.map(({ user, studentRecord }, index) => ({
        userId: user._id,
        studentRecordId: studentRecord._id,
        studentId: studentRecord.studentId,
        name: `สมาชิก ${index}`,
      })),
    });
    const first = members[0];
    const payment = await PaymentModel.create({
      groupId: TEST_GROUP_ID,
      collectionId: collection._id,
      userId: first.user._id,
      studentRecordId: first.studentRecord._id,
      originalAmountSatang: 10000,
      balanceAppliedSatang: 0,
      netAmountDueSatang: 10000,
      status: "unpaid",
    });
    await NotificationJobModel.create({
      groupId: TEST_GROUP_ID,
      type: "collection_notice",
      recipientEmail: first.user.email,
      recipientUserId: first.user._id,
      collectionId: collection._id,
      paymentId: payment._id,
      templateData: {},
    });
    if (deleteLastUser) await UserModel.deleteOne({ _id: members[2].user._id });

    return { cycle, collection, windowStart };
  }

  test("resumes missing payments and advances only after completion", async () => {
    const { cycle, collection, windowStart } = await seedFixture();

    const result = await runDueCycles(null);
    assert.equal(
      await PaymentModel.countDocuments({ collectionId: collection._id }),
      3,
      JSON.stringify(result)
    );
    assert.equal(
      result.skipped.find((item) => String(item.cycleId) === String(cycle._id))?.reason,
      "duplicate-run-key"
    );
    const freshCycle = await BillingCycleModel.findById(cycle._id).lean();
    assert.ok(freshCycle!.nextRunAt > windowStart);
    assert.equal(
      await NotificationJobModel.countDocuments({
        collectionId: collection._id,
        paymentId: { $ne: null },
      }),
      3
    );
  });

  test("an expired deadline leaves the cycle window unchanged", async () => {
    const { cycle, windowStart } = await seedFixture();

    const result = await runDueCycles(null, { deadline: createDeadline(0) });
    assert.equal(result.collectionsCreated, 0);
    const freshCycle = await BillingCycleModel.findById(cycle._id).lean();
    assert.equal(freshCycle!.nextRunAt.toISOString(), windowStart.toISOString());
  });

  test("a deleted snapshot user does not wedge the cycle", async () => {
    const { cycle, collection, windowStart } = await seedFixture({
      deleteLastUser: true,
    });

    const result = await runDueCycles(null);
    assert.equal(
      await PaymentModel.countDocuments({ collectionId: collection._id }),
      2,
      JSON.stringify(result)
    );
    assert.equal(result.skipped[0]?.reason, "duplicate-run-key");
    const freshCycle = await BillingCycleModel.findById(cycle._id).lean();
    assert.ok(freshCycle!.nextRunAt > windowStart);
  });
});
