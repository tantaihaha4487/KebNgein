import assert from "node:assert/strict";
import test, { after, before, beforeEach } from "node:test";
import mongoose from "mongoose";
import { enqueueAdminSlipSubmittedNotice } from "@/lib/notifications/enqueue";
import { CohortGroupModel, NotificationJobModel, UserModel } from "@/lib/db/models";
import { clearCollections, connectTestDb, disconnectTestDb, TEST_GROUP_ID } from "../setup/test-db";

before(connectTestDb);
after(disconnectTestDb);
beforeEach(() => clearCollections("users", "notificationjobs"));

const notification = {
  paymentId: new mongoose.Types.ObjectId(),
  collectionId: new mongoose.Types.ObjectId(),
  templateData: {
    memberName: "สมาชิก",
    collectionTitle: "รายการทดสอบ",
    submittedPaidAmountSatang: 10000,
    reviewUrl: "/admin/65/payments",
  },
};

test("slip notices go to active admins of the cohort", async () => {
  await UserModel.create({
    googleId: "group-admin-recipient",
    email: "group-admin@ubu.ac.th",
    name: "แอดมินรุ่น",
    status: "active",
    isGroupAdmin: true,
    groupId: TEST_GROUP_ID,
  });
  await UserModel.create({
    googleId: "inactive-group-admin-recipient",
    email: "inactive-group-admin@ubu.ac.th",
    name: "แอดมินปิดใช้",
    status: "disabled",
    isGroupAdmin: true,
    groupId: TEST_GROUP_ID,
  });

  await enqueueAdminSlipSubmittedNotice({ groupId: TEST_GROUP_ID, ...notification });
  const jobs = await NotificationJobModel.find({ groupId: TEST_GROUP_ID }).lean();
  assert.deepEqual(jobs.map((job) => job.recipientEmail), ["group-admin@ubu.ac.th"]);
});

test("slip notices fall back to all active super admins when a cohort has none", async () => {
  const other = await CohortGroupModel.create({ cohortCode: "66" });
  await UserModel.create({
    googleId: "super-recipient-one",
    email: "super-one@ubu.ac.th",
    name: "Super One",
    status: "active",
    isSuperAdmin: true,
    superAdminSource: "ui",
  });
  await UserModel.create({
    googleId: "super-recipient-two",
    email: "super-two@ubu.ac.th",
    name: "Super Two",
    status: "active",
    isSuperAdmin: true,
    superAdminSource: "env",
  });

  await enqueueAdminSlipSubmittedNotice({ groupId: other._id, ...notification, paymentId: new mongoose.Types.ObjectId(), collectionId: new mongoose.Types.ObjectId() });
  const jobs = await NotificationJobModel.find({ groupId: other._id }).sort({ recipientEmail: 1 }).lean();
  assert.deepEqual(jobs.map((job) => job.recipientEmail), ["super-one@ubu.ac.th", "super-two@ubu.ac.th"]);
});
