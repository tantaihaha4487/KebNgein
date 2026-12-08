import assert from "node:assert/strict";
import test, { after, before, beforeEach } from "node:test";
import mongoose from "mongoose";
import { createNotifyUnpaidPost } from "@/app/api/admin/[cohort]/collections/[collectionId]/notify-unpaid/handler";
import { backfillMemberRetroactiveCollections } from "@/lib/billing/retroactive-member-billing";
import { getDisplayPaymentStatus } from "@/lib/billing/overdue";
import { AuthorizationError } from "@/lib/auth/session";
import {
  APP_SETTINGS_ID,
  AppSettingsModel,
  AuditLogModel,
  CohortGroupModel,
  CollectionModel,
  NotificationJobModel,
  PaymentModel,
  StudentRecordModel,
  UserModel,
} from "@/lib/db/models";
import { getSettings } from "@/lib/settings/get-settings";
import { clearCollections, connectTestDb, disconnectTestDb, TEST_GROUP_ID } from "../setup/test-db";

before(connectTestDb);
after(disconnectTestDb);
beforeEach(async () => {
  await clearCollections(
    "appsettings",
    "auditlogs",
    "collections",
    "notificationjobs",
    "payments",
    "studentrecords",
    "users",
  );
});

async function seedCohortAndMember(opts: {
  includeAdminsInCollections?: boolean;
  isGroupAdmin?: boolean;
  balanceSatang?: number;
} = {}) {
  await CohortGroupModel.updateOne(
    { _id: TEST_GROUP_ID },
    {
      $set: {
        status: "active",
        "settings.includeAdminsInCollections": opts.includeAdminsInCollections ?? false,
      },
    },
  );
  const cohort = await CohortGroupModel.findById(TEST_GROUP_ID).lean();
  const suffix = Math.floor(1000 + Math.random() * 9000);
  const userId = new mongoose.Types.ObjectId();
  const studentRecord = await StudentRecordModel.create({
    studentId: `6511454${suffix}`,
    fullName: "Late Joined Member",
    groupId: TEST_GROUP_ID,
    status: "linked",
    linkedUserId: userId,
  });
  const user = await UserModel.create({
    _id: userId,
    googleId: `google-${suffix}-${userId}`,
    email: `late-${suffix}@ubu.ac.th`,
    name: "Late Joined Member",
    status: "active",
    groupId: TEST_GROUP_ID,
    studentRecordId: studentRecord._id,
    isGroupAdmin: opts.isGroupAdmin ?? false,
    balanceSatang: opts.balanceSatang ?? 0,
  });
  return { cohort: cohort!, user, studentRecord };
}

test("billRetroactivelyOnMemberLink defaults to false and skips backfilling collections when disabled", async () => {
  const settings = await getSettings();
  assert.equal(settings.billRetroactivelyOnMemberLink, false);

  const { user } = await seedCohortAndMember();
  await CollectionModel.create({
    groupId: TEST_GROUP_ID,
    type: "urgent",
    title: "Existing Urgent Bill",
    amountPerMemberSatang: 7000,
    dueDate: new Date(Date.now() + 7 * 86_400_000),
    status: "active",
    memberSnapshot: [],
  });

  const result = await backfillMemberRetroactiveCollections({
    userId: user._id,
    groupId: TEST_GROUP_ID,
    source: "self_onboarding",
  });
  assert.equal(result.enabled, false);
  assert.equal(result.paymentsCreated, 0);

  const paymentCount = await PaymentModel.countDocuments({ groupId: TEST_GROUP_ID, userId: user._id });
  assert.equal(paymentCount, 0);
});

test("retroactive billing creates payments for active/completed (not cancelled) collections, marks overdue at read-time, reopens completed, sends zero emails, and is idempotent", async () => {
  await AppSettingsModel.findOneAndUpdate(
    { _id: APP_SETTINGS_ID },
    { $set: { billRetroactivelyOnMemberLink: true } },
    { upsert: true },
  );

  const existingUserId = new mongoose.Types.ObjectId();
  const existingRecord = await StudentRecordModel.create({
    studentId: "65114540001",
    fullName: "Existing Settled Member",
    groupId: TEST_GROUP_ID,
    status: "linked",
    linkedUserId: existingUserId,
  });
  await UserModel.create({
    _id: existingUserId,
    googleId: `google-existing-${existingUserId}`,
    email: "existing@ubu.ac.th",
    name: "Existing Settled Member",
    status: "active",
    groupId: TEST_GROUP_ID,
    studentRecordId: existingRecord._id,
  });

  const pastDue = new Date("2025-01-01T16:59:59.000Z");
  const futureDue = new Date(Date.now() + 14 * 86_400_000);

  const pastDueActive = await CollectionModel.create({
    groupId: TEST_GROUP_ID,
    type: "urgent",
    title: "Past Due Active",
    amountPerMemberSatang: 10000,
    dueDate: pastDue,
    status: "active",
    memberSnapshot: [
      {
        userId: existingUserId,
        studentRecordId: existingRecord._id,
        studentId: existingRecord.studentId,
        name: "Existing Settled Member",
      },
    ],
  });

  const completedCol = await CollectionModel.create({
    groupId: TEST_GROUP_ID,
    type: "urgent",
    title: "Previously Completed",
    amountPerMemberSatang: 5000,
    dueDate: futureDue,
    status: "completed",
    memberSnapshot: [
      {
        userId: existingUserId,
        studentRecordId: existingRecord._id,
        studentId: existingRecord.studentId,
        name: "Existing Settled Member",
      },
    ],
  });
  await PaymentModel.create({
    groupId: TEST_GROUP_ID,
    collectionId: completedCol._id,
    userId: existingUserId,
    studentRecordId: existingRecord._id,
    originalAmountSatang: 5000,
    netAmountDueSatang: 5000,
    paidAmountSatang: 5000,
    status: "paid",
  });

  const cancelledCol = await CollectionModel.create({
    groupId: TEST_GROUP_ID,
    type: "urgent",
    title: "Cancelled Bill",
    amountPerMemberSatang: 8000,
    dueDate: futureDue,
    status: "cancelled",
    memberSnapshot: [],
  });

  const { user, studentRecord } = await seedCohortAndMember({ balanceSatang: 3000 });

  const firstRun = await backfillMemberRetroactiveCollections({
    userId: user._id,
    groupId: TEST_GROUP_ID,
    source: "self_onboarding",
  });
  assert.equal(firstRun.enabled, true);
  assert.equal(firstRun.collectionsChecked, 2);
  assert.equal(firstRun.paymentsCreated, 2);
  assert.equal(firstRun.paidByCredit, 0);

  // Zero automatic email jobs created
  assert.equal(await NotificationJobModel.countDocuments({ groupId: TEST_GROUP_ID }), 0);

  const overduePayment = await PaymentModel.findOne({
    groupId: TEST_GROUP_ID,
    collectionId: pastDueActive._id,
    userId: user._id,
  }).lean();
  assert.ok(overduePayment);
  assert.equal(overduePayment.status, "unpaid");
  assert.equal(overduePayment.balanceAppliedSatang, 3000);
  assert.equal(overduePayment.netAmountDueSatang, 7000);
  assert.equal(
    getDisplayPaymentStatus("unpaid", pastDueActive.dueDate, new Date("2026-01-01T00:00:00Z")),
    "overdue",
  );

  // Completed collection was reopened to active and includes new member in memberSnapshot
  const updatedCompleted = await CollectionModel.findById(completedCol._id).lean();
  assert.equal(updatedCompleted?.status, "active");
  assert.equal(
    updatedCompleted?.memberSnapshot.filter((m) => String(m.studentRecordId) === String(studentRecord._id)).length,
    1,
  );

  // Cancelled collection untouched
  const cancelledPayment = await PaymentModel.findOne({
    groupId: TEST_GROUP_ID,
    collectionId: cancelledCol._id,
    userId: user._id,
  }).lean();
  assert.equal(cancelledPayment, null);

  // Second run is strictly idempotent
  const secondRun = await backfillMemberRetroactiveCollections({
    userId: user._id,
    groupId: TEST_GROUP_ID,
    source: "admin_link",
  });
  assert.equal(secondRun.paymentsCreated, 0);
  const refreshedCompleted = await CollectionModel.findById(completedCol._id).lean();
  assert.equal(
    refreshedCompleted?.memberSnapshot.filter((m) => String(m.studentRecordId) === String(studentRecord._id)).length,
    1,
  );

  const auditCount = await AuditLogModel.countDocuments({
    groupId: TEST_GROUP_ID,
    action: "retroactive_billed",
    entityId: user._id,
  });
  assert.equal(auditCount, 1);
});

test("retroactive billing skips group admin when includeAdminsInCollections is false", async () => {
  await AppSettingsModel.findOneAndUpdate(
    { _id: APP_SETTINGS_ID },
    { $set: { billRetroactivelyOnMemberLink: true } },
    { upsert: true },
  );
  await CollectionModel.create({
    groupId: TEST_GROUP_ID,
    type: "urgent",
    title: "Member Only Bill",
    amountPerMemberSatang: 5000,
    dueDate: new Date(Date.now() + 7 * 86_400_000),
    status: "active",
    memberSnapshot: [],
  });

  const { user } = await seedCohortAndMember({ includeAdminsInCollections: false, isGroupAdmin: true });
  const result = await backfillMemberRetroactiveCollections({
    userId: user._id,
    groupId: TEST_GROUP_ID,
    source: "admin_approve",
  });
  assert.equal(result.paymentsCreated, 0);
});

test("notify-unpaid route queues emails only for unpaid/rejected members who have not received a notice yet", async () => {
  const { cohort } = await seedCohortAndMember();
  await AppSettingsModel.findOneAndUpdate(
    { _id: APP_SETTINGS_ID },
    { $set: { emailSendingEnabled: true } },
    { upsert: true },
  );

  const mkUser = async (suffix: string, email: string) => {
    const uid = new mongoose.Types.ObjectId();
    const rec = await StudentRecordModel.create({
      studentId: `6511459${suffix}`,
      fullName: `Member ${suffix}`,
      groupId: TEST_GROUP_ID,
      status: "linked",
      linkedUserId: uid,
    });
    const u = await UserModel.create({
      _id: uid,
      googleId: `g-${suffix}-${uid}`,
      email,
      name: `Member ${suffix}`,
      status: "active",
      groupId: TEST_GROUP_ID,
      studentRecordId: rec._id,
    });
    return { u, rec };
  };

  const uNotifiedAlready = await mkUser("1001", "old-unpaid@ubu.ac.th");
  const uNewUnpaid = await mkUser("1002", "new-unpaid@ubu.ac.th");
  const uNewRejected = await mkUser("1003", "new-rejected@ubu.ac.th");
  const uPaid = await mkUser("1004", "already-paid@ubu.ac.th");

  const collection = await CollectionModel.create({
    groupId: TEST_GROUP_ID,
    type: "urgent",
    title: "Sport Day Fee",
    reason: "Shared event budget",
    amountPerMemberSatang: 7000,
    dueDate: new Date(Date.now() + 7 * 86_400_000),
    status: "active",
    memberSnapshot: [uNotifiedAlready, uNewUnpaid, uNewRejected, uPaid].map(({ u, rec }) => ({
      userId: u._id,
      studentRecordId: rec._id,
      studentId: rec.studentId,
      name: u.name,
    })),
  });

  const pOldUnpaid = await PaymentModel.create({
    groupId: TEST_GROUP_ID,
    collectionId: collection._id,
    userId: uNotifiedAlready.u._id,
    studentRecordId: uNotifiedAlready.rec._id,
    originalAmountSatang: 7000,
    netAmountDueSatang: 7000,
    status: "unpaid",
  });
  await NotificationJobModel.create({
    groupId: TEST_GROUP_ID,
    type: "collection_notice",
    recipientEmail: uNotifiedAlready.u.email,
    recipientUserId: uNotifiedAlready.u._id,
    collectionId: collection._id,
    paymentId: pOldUnpaid._id,
    status: "sent",
  });

  const pNewUnpaid = await PaymentModel.create({
    groupId: TEST_GROUP_ID,
    collectionId: collection._id,
    userId: uNewUnpaid.u._id,
    studentRecordId: uNewUnpaid.rec._id,
    originalAmountSatang: 7000,
    netAmountDueSatang: 7000,
    status: "unpaid",
  });
  const pNewRejected = await PaymentModel.create({
    groupId: TEST_GROUP_ID,
    collectionId: collection._id,
    userId: uNewRejected.u._id,
    studentRecordId: uNewRejected.rec._id,
    originalAmountSatang: 7000,
    netAmountDueSatang: 7000,
    status: "rejected",
  });
  await PaymentModel.create({
    groupId: TEST_GROUP_ID,
    collectionId: collection._id,
    userId: uPaid.u._id,
    studentRecordId: uPaid.rec._id,
    originalAmountSatang: 7000,
    netAmountDueSatang: 7000,
    paidAmountSatang: 7000,
    status: "paid",
  });

  const adminId = String(new mongoose.Types.ObjectId());
  const handler = createNotifyUnpaidPost({
    authorize: async () => ({
      user: {
        id: adminId,
        email: "admin@ubu.ac.th",
        name: "Cohort Admin",
        groupId: String(TEST_GROUP_ID),
        role: "admin",
        isGroupAdmin: true,
        isSuperAdmin: false,
        status: "active",
        studentRecordId: String(new mongoose.Types.ObjectId()),
      },
      cohort,
      cohortCode: cohort.cohortCode,
      groupId: String(TEST_GROUP_ID),
    }),
  });

  const res = await handler(
    new Request(`http://localhost/api/admin/${cohort.cohortCode}/collections/${collection._id}/notify-unpaid`, {
      method: "POST",
    }),
    { params: Promise.resolve({ cohort: cohort.cohortCode, collectionId: String(collection._id) }) },
  );
  assert.equal(res.status, 200);
  const body = (await res.json()) as { ok: boolean; queued: number; skipped: number };
  assert.deepEqual(body, { ok: true, queued: 2, skipped: 1 });

  const queuedJobs = await NotificationJobModel.find({
    groupId: TEST_GROUP_ID,
    collectionId: collection._id,
    status: "queued",
  }).lean();
  const queuedPaymentIds = new Set(queuedJobs.map((j) => String(j.paymentId)));
  assert.deepEqual(queuedPaymentIds, new Set([String(pNewUnpaid._id), String(pNewRejected._id)]));

  const updatedCol = await CollectionModel.findById(collection._id).lean();
  assert.equal(updatedCol?.notificationSummary?.queued, 2);

  // Second click is idempotent (queued: 0)
  const res2 = await handler(
    new Request(`http://localhost/api/admin/${cohort.cohortCode}/collections/${collection._id}/notify-unpaid`, {
      method: "POST",
    }),
    { params: Promise.resolve({ cohort: cohort.cohortCode, collectionId: String(collection._id) }) },
  );
  assert.equal(res2.status, 200);
  assert.deepEqual(await res2.json(), { ok: true, queued: 0, skipped: 3 });

  // Cross-cohort denial returns 404
  const crossCohortHandler = createNotifyUnpaidPost({
    authorize: async () => {
      throw new AuthorizationError("Not found", 404);
    },
  });
  const res404 = await crossCohortHandler(
    new Request(`http://localhost/api/admin/99/collections/${collection._id}/notify-unpaid`, { method: "POST" }),
    { params: Promise.resolve({ cohort: "99", collectionId: String(collection._id) }) },
  );
  assert.equal(res404.status, 404);

  // Disabled email setting returns 409
  await AppSettingsModel.findOneAndUpdate({ _id: APP_SETTINGS_ID }, { $set: { emailSendingEnabled: false } });
  const res409 = await handler(
    new Request(`http://localhost/api/admin/${cohort.cohortCode}/collections/${collection._id}/notify-unpaid`, {
      method: "POST",
    }),
    { params: Promise.resolve({ cohort: cohort.cohortCode, collectionId: String(collection._id) }) },
  );
  assert.equal(res409.status, 409);
});
