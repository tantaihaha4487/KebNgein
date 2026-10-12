import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { connectTestDb, disconnectTestDb, clearCollections } from "../setup/test-db";
import { createCollectionWithPayments } from "@/lib/billing/create-collection";
import { nextSendTime } from "@/lib/notifications/send-window";
import {
  APP_SETTINGS_ID,
  AppSettingsModel,
  NotificationJobModel,
  StudentRecordModel,
  UserModel,
} from "@/lib/db/models";

/**
 * The behavioural half of the send-time setting: `nextSendTime` is unit-tested on its own,
 * but until this ran nothing proved the setting was actually consulted. `defaultCycleSendTime`
 * shipped for several phases as config that no code path read.
 */
describe("recurring collection notice scheduling", () => {
  before(async () => {
    await connectTestDb();
  });

  after(async () => {
    await disconnectTestDb();
  });

  beforeEach(async () => {
    await clearCollections(
      "collections",
      "payments",
      "notificationjobs",
      "users",
      "studentrecords",
      "appsettings",
      "memberbalanceledgers",
      "auditlogs"
    );
    await seedEligibleMember();
  });

  async function seedEligibleMember() {
    const record = await StudentRecordModel.create({
      studentId: "60123456789",
      fullName: "ทดสอบ ตั้งเวลา",
      status: "linked",
    });
    await UserModel.create({
      googleId: String(new mongoose.Types.ObjectId()),
      email: `schedule-${new mongoose.Types.ObjectId()}@ubu.ac.th`,
      name: "ทดสอบ ตั้งเวลา",
      role: "member",
      status: "active",
      studentRecordId: record._id,
      studentId: record.studentId,
      balanceSatang: 0,
      pdpaAcceptedAt: new Date(),
    });
  }

  async function setSendMode(instant: boolean, time: string) {
    await AppSettingsModel.findOneAndUpdate(
      { _id: APP_SETTINGS_ID },
      { $set: { sendCycleNoticesInstantly: instant, defaultCycleSendTime: time } },
      { upsert: true, returnDocument: "after" }
    );
  }

  async function create(type: "recurring" | "urgent") {
    return createCollectionWithPayments({
      type,
      title: `ค่าส่วนกลาง ${new mongoose.Types.ObjectId()}`,
      reason: "ทดสอบการตั้งเวลาส่ง",
      amountPerMemberSatang: 10000,
      dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      createdBy: null,
    });
  }

  async function onlyJobScheduledFor(): Promise<Date> {
    const jobs = await NotificationJobModel.find({ type: "collection_notice" }).lean();
    assert.equal(jobs.length, 1, "expected exactly one queued collection notice");
    return jobs[0].scheduledFor as Date;
  }

  test("holds a recurring collection's notices until the configured send time", async () => {
    await setSendMode(false, "08:00");
    const before = new Date();

    const result = await create("recurring");
    assert.equal(result.notificationsQueued, 1);

    const scheduledFor = await onlyJobScheduledFor();
    const expected = nextSendTime("08:00", before);
    // Same send window, allowing for the clock moving during the create call.
    assert.ok(
      Math.abs(scheduledFor.getTime() - expected.getTime()) < 60_000,
      `expected ~${expected.toISOString()}, got ${scheduledFor.toISOString()}`
    );
    assert.ok(scheduledFor.getTime() >= before.getTime(), "send time must not be in the past");
  });

  test("queues immediately when the instant toggle is on, ignoring the stored time", async () => {
    await setSendMode(true, "08:00");
    const before = new Date();

    await create("recurring");

    const scheduledFor = await onlyJobScheduledFor();
    assert.ok(
      scheduledFor.getTime() - before.getTime() < 60_000,
      `expected an immediate send, got ${scheduledFor.toISOString()}`
    );
  });

  test("never delays an urgent collection, whatever the cycle send time says", async () => {
    await setSendMode(false, "08:00");
    const before = new Date();

    await create("urgent");

    const scheduledFor = await onlyJobScheduledFor();
    assert.ok(
      scheduledFor.getTime() - before.getTime() < 60_000,
      `urgent notices must send immediately, got ${scheduledFor.toISOString()}`
    );
  });

  test("excludes an active user whose linked Student Record is disabled", async () => {
    const userId = new mongoose.Types.ObjectId();
    const disabledRecord = await StudentRecordModel.create({
      studentId: "60123456780",
      fullName: "ทดสอบ ปิดสถานะ",
      status: "disabled",
      linkedUserId: userId,
    });
    await UserModel.create({
      _id: userId,
      googleId: String(new mongoose.Types.ObjectId()),
      email: `disabled-roster-${new mongoose.Types.ObjectId()}@ubu.ac.th`,
      name: "ทดสอบ ปิดสถานะ",
      role: "member",
      status: "active",
      studentRecordId: disabledRecord._id,
      studentId: disabledRecord.studentId,
      balanceSatang: 0,
      pdpaAcceptedAt: new Date(),
    });

    const result = await create("urgent");

    assert.equal(result.memberCount, 1);
    assert.equal(result.totalOriginalAmountSatang, 10000);
  });

  test("defaults to sending instantly when the field is missing (pre-existing settings doc)", async () => {
    await AppSettingsModel.findOneAndUpdate(
      { _id: APP_SETTINGS_ID },
      { $set: { defaultCycleSendTime: "08:00" }, $unset: { sendCycleNoticesInstantly: "" } },
      { upsert: true, returnDocument: "after" }
    );
    const before = new Date();

    await create("recurring");

    const scheduledFor = await onlyJobScheduledFor();
    assert.ok(
      scheduledFor.getTime() - before.getTime() < 60_000,
      `expected the pre-existing behaviour (immediate), got ${scheduledFor.toISOString()}`
    );
  });
});
