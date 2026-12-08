import assert from "node:assert/strict";
import test, { after, before, beforeEach } from "node:test";
import mongoose from "mongoose";
import { createNotifyUnpaidPost } from "@/app/api/admin/[cohort]/collections/[collectionId]/notify-unpaid/handler";
import {
  acquireCollectionMutationLock,
  releaseCollectionMutationLock,
} from "@/lib/billing/collection-mutation-lock";
import {
  backfillMemberRetroactiveCollections,
  processPendingRetroactiveBillings,
  RETROACTIVE_BILLING_RETRY_MS,
  scheduleAndRunRetroactiveBilling,
} from "@/lib/billing/retroactive-member-billing";
import { buildCycleRunKey, runDueCycles } from "@/lib/billing/run-due-cycles";
import { linkStudentRecord } from "@/lib/onboarding/link-student-record";
import { getDisplayPaymentStatus } from "@/lib/billing/overdue";
import { processNotificationQueue } from "@/lib/notifications/process-queue";
import { AuthorizationError } from "@/lib/auth/session";
import {
  APP_SETTINGS_ID,
  AppSettingsModel,
  AuditLogModel,
  BillingCycleModel,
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
    "billingcycles",
    "collections",
    "memberbalanceledgers",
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

test("[P1] temporarily locked collection is recorded as pending and recovered with one bill and zero automatic emails", async () => {
  await AppSettingsModel.findOneAndUpdate(
    { _id: APP_SETTINGS_ID },
    { $set: { billRetroactivelyOnMemberLink: true } },
    { upsert: true },
  );

  const lockedCollection = await CollectionModel.create({
    groupId: TEST_GROUP_ID,
    type: "urgent",
    title: "Locked During Onboarding",
    amountPerMemberSatang: 9000,
    dueDate: new Date(Date.now() + 7 * 86_400_000),
    status: "active",
    memberSnapshot: [],
  });
  const unlockedCollection = await CollectionModel.create({
    groupId: TEST_GROUP_ID,
    type: "urgent",
    title: "Unlocked Collection",
    amountPerMemberSatang: 5000,
    dueDate: new Date(Date.now() + 7 * 86_400_000),
    status: "active",
    memberSnapshot: [],
  });

  const { user } = await seedCohortAndMember();
  const baseNow = new Date(Date.now() + 5_000);

  // Admin temporarily holds exclusive edit lock on one collection
  const editLock = await acquireCollectionMutationLock({
    collectionId: lockedCollection._id,
    groupId: TEST_GROUP_ID,
    mode: "edit",
  });
  assert.equal(editLock.ok, true);
  if (!editLock.ok) throw new Error("expected edit lock");

  const initialRun = await scheduleAndRunRetroactiveBilling({
    userId: user._id,
    groupId: TEST_GROUP_ID,
    source: "self_onboarding",
    now: () => baseNow,
  });

  assert.equal(initialRun.enabled, true);
  assert.equal(initialRun.paymentsCreated, 1);
  assert.equal(initialRun.skippedForLock, 1);
  assert.equal(initialRun.deferred, true);

  const pendingUser = await UserModel.findById(user._id).lean();
  assert.ok(pendingUser?.pendingRetroactiveBilling);
  assert.equal(
    await PaymentModel.countDocuments({ groupId: TEST_GROUP_ID, collectionId: lockedCollection._id, userId: user._id }),
    0,
  );
  assert.equal(
    await PaymentModel.countDocuments({ groupId: TEST_GROUP_ID, collectionId: unlockedCollection._id, userId: user._id }),
    1,
  );

  // Edit finishes and releases the lock
  await releaseCollectionMutationLock({
    collectionId: lockedCollection._id,
    groupId: TEST_GROUP_ID,
    token: editLock.token,
  });

  const retryNow = new Date(baseNow.getTime() + RETROACTIVE_BILLING_RETRY_MS + 1_000);
  const recovery = await processPendingRetroactiveBillings({ now: () => retryNow });
  assert.deepEqual(recovery, {
    attempted: 1,
    completed: 1,
    deferred: 0,
    paymentsCreated: 1,
  });

  const clearedUser = await UserModel.findById(user._id).lean();
  assert.equal(clearedUser?.pendingRetroactiveBilling, null);
  assert.equal(
    await PaymentModel.countDocuments({ groupId: TEST_GROUP_ID, collectionId: lockedCollection._id, userId: user._id }),
    1,
  );
  assert.equal(
    await PaymentModel.countDocuments({ groupId: TEST_GROUP_ID, collectionId: unlockedCollection._id, userId: user._id }),
    1,
  );
  assert.equal(await NotificationJobModel.countDocuments({ groupId: TEST_GROUP_ID }), 0);
});

test("[P2] payments with balanceInitializationPending are excluded from notify-unpaid and deferred by notification queue", async () => {
  const { cohort, user, studentRecord } = await seedCohortAndMember();
  await AppSettingsModel.findOneAndUpdate(
    { _id: APP_SETTINGS_ID },
    { $set: { emailSendingEnabled: true } },
    { upsert: true },
  );

  const collection = await CollectionModel.create({
    groupId: TEST_GROUP_ID,
    type: "urgent",
    title: "Initializing Balance Collection",
    amountPerMemberSatang: 10000,
    dueDate: new Date(Date.now() + 7 * 86_400_000),
    status: "active",
    memberSnapshot: [
      {
        userId: user._id,
        studentRecordId: studentRecord._id,
        studentId: studentRecord.studentId,
        name: user.name,
      },
    ],
  });

  const pendingInitPayment = await PaymentModel.create({
    groupId: TEST_GROUP_ID,
    collectionId: collection._id,
    userId: user._id,
    studentRecordId: studentRecord._id,
    originalAmountSatang: 10000,
    netAmountDueSatang: 10000,
    balanceInitializationPending: true,
    status: "unpaid",
  });

  // 1. notify-unpaid must exclude balanceInitializationPending payments
  const handler = createNotifyUnpaidPost({
    authorize: async () => ({
      user: {
        id: String(new mongoose.Types.ObjectId()),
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

  const notifyRes = await handler(
    new Request(`http://localhost/api/admin/${cohort.cohortCode}/collections/${collection._id}/notify-unpaid`, {
      method: "POST",
    }),
    { params: Promise.resolve({ cohort: cohort.cohortCode, collectionId: String(collection._id) }) },
  );
  assert.equal(notifyRes.status, 200);
  assert.deepEqual(await notifyRes.json(), { ok: true, queued: 0, skipped: 0 });
  assert.equal(await NotificationJobModel.countDocuments({ groupId: TEST_GROUP_ID }), 0);

  // 2. Even if a job already exists in queue, processNotificationQueue must NOT send before balance initialization settles
  const now = new Date();
  const job = await NotificationJobModel.create({
    groupId: TEST_GROUP_ID,
    type: "collection_notice",
    recipientEmail: user.email,
    recipientUserId: user._id,
    collectionId: collection._id,
    paymentId: pendingInitPayment._id,
    scheduledFor: now,
    templateData: {
      memberName: user.name,
      collectionTitle: collection.title,
      reason: "",
      dueDate: collection.dueDate.toISOString(),
      originalAmountSatang: 10000,
      balanceAppliedSatang: 0,
      netAmountDueSatang: 10000,
      studentId: studentRecord.studentId,
      paymentUrl: `http://localhost/payments/${pendingInitPayment._id}`,
    },
  });

  const sentCalls: Array<{ subject: string; html: string }> = [];
  const firstQueueRun = await processNotificationQueue({
    groupId: TEST_GROUP_ID,
    now: () => now,
    send: async (msg) => {
      sentCalls.push({ subject: msg.subject, html: msg.html });
      return { id: "msg-1" };
    },
  });
  assert.equal(firstQueueRun.sent, 0);
  assert.equal(sentCalls.length, 0);

  const deferredJob = await NotificationJobModel.findById(job._id).lean();
  assert.equal(deferredJob?.status, "queued");
  assert.equal(deferredJob?.attempts, 0);

  // Finalize balance as partial credit (30 THB applied -> 70 THB net due) and advance past defer delay
  await PaymentModel.updateOne(
    { _id: pendingInitPayment._id },
    {
      $set: {
        balanceInitializationPending: false,
        balanceAppliedSatang: 3000,
        netAmountDueSatang: 7000,
      },
    },
  );

  const secondQueueRun = await processNotificationQueue({
    groupId: TEST_GROUP_ID,
    now: () => new Date(now.getTime() + 35_000),
    send: async (msg) => {
      sentCalls.push({ subject: msg.subject, html: msg.html });
      return { id: "msg-2" };
    },
  });
  assert.equal(secondQueueRun.sent, 1);
  assert.equal(sentCalls.length, 1);
  assert.match(sentCalls[0]!.html, /70\.00/);
});

test("[P1] re-reads collection amount under lease after concurrent admin edit completes", async () => {
  await AppSettingsModel.findOneAndUpdate(
    { _id: APP_SETTINGS_ID },
    { $set: { billRetroactivelyOnMemberLink: true } },
    { upsert: true },
  );

  // Member starts with 120.00 THB credit. Old collection amount (100.00 THB) would have
  // become paid_by_credit, whereas updated amount (150.00 THB) leaves 30.00 THB unpaid.
  const { user } = await seedCohortAndMember({ balanceSatang: 12_000 });

  const collection = await CollectionModel.create({
    groupId: TEST_GROUP_ID,
    type: "urgent",
    title: "Editable Amount Collection",
    amountPerMemberSatang: 10_000,
    dueDate: new Date(Date.now() + 7 * 86_400_000),
    status: "active",
    memberSnapshot: [],
  });

  const result = await backfillMemberRetroactiveCollections({
    userId: user._id,
    groupId: TEST_GROUP_ID,
    source: "self_onboarding",
    onBeforeAcquireLease: async (collectionId) => {
      if (collectionId === String(collection._id)) {
        await CollectionModel.updateOne(
          { _id: collection._id, groupId: TEST_GROUP_ID },
          { $set: { amountPerMemberSatang: 15_000 } },
        );
      }
    },
  });

  assert.equal(result.paymentsCreated, 1);
  assert.equal(result.paidByCredit, 0);

  const payment = await PaymentModel.findOne({
    groupId: TEST_GROUP_ID,
    collectionId: collection._id,
    userId: user._id,
  }).lean();
  assert.equal(payment?.originalAmountSatang, 15_000);
  assert.equal(payment?.balanceAppliedSatang, 12_000);
  assert.equal(payment?.netAmountDueSatang, 3_000);
  assert.equal(payment?.status, "unpaid");
  assert.equal(payment?.retroactive, true);
});

test("[P2] zero-due unpaid bills are excluded from notify-unpaid and cancelled by notification worker if due drops to zero", async () => {
  const { cohort, user: positiveUser, studentRecord: positiveRecord } = await seedCohortAndMember();
  const { user: zeroUser, studentRecord: zeroRecord } = await seedCohortAndMember();
  await AppSettingsModel.findOneAndUpdate(
    { _id: APP_SETTINGS_ID },
    { $set: { emailSendingEnabled: true } },
    { upsert: true },
  );

  const collection = await CollectionModel.create({
    groupId: TEST_GROUP_ID,
    type: "urgent",
    title: "Reduced Amount Collection",
    amountPerMemberSatang: 5_000,
    dueDate: new Date(Date.now() + 7 * 86_400_000),
    status: "active",
    memberSnapshot: [
      {
        userId: positiveUser._id,
        studentRecordId: positiveRecord._id,
        studentId: positiveRecord.studentId,
        name: positiveUser.name,
      },
      {
        userId: zeroUser._id,
        studentRecordId: zeroRecord._id,
        studentId: zeroRecord.studentId,
        name: zeroUser.name,
      },
    ],
  });

  const positivePayment = await PaymentModel.create({
    groupId: TEST_GROUP_ID,
    collectionId: collection._id,
    userId: positiveUser._id,
    studentRecordId: positiveRecord._id,
    originalAmountSatang: 5_000,
    netAmountDueSatang: 5_000,
    status: "unpaid",
  });
  await PaymentModel.create({
    groupId: TEST_GROUP_ID,
    collectionId: collection._id,
    userId: zeroUser._id,
    studentRecordId: zeroRecord._id,
    originalAmountSatang: 5_000,
    balanceAppliedSatang: 5_000,
    netAmountDueSatang: 0,
    status: "unpaid",
  });

  const handler = createNotifyUnpaidPost({
    authorize: async () => ({
      user: {
        id: String(new mongoose.Types.ObjectId()),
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

  const notifyRes = await handler(
    new Request(`http://localhost/api/admin/${cohort.cohortCode}/collections/${collection._id}/notify-unpaid`, {
      method: "POST",
    }),
    { params: Promise.resolve({ cohort: cohort.cohortCode, collectionId: String(collection._id) }) },
  );
  assert.equal(notifyRes.status, 200);
  assert.deepEqual(await notifyRes.json(), { ok: true, queued: 1, skipped: 0 });

  const queuedJobs = await NotificationJobModel.find({
    groupId: TEST_GROUP_ID,
    collectionId: collection._id,
  }).lean();
  assert.equal(queuedJobs.length, 1);
  assert.equal(String(queuedJobs[0]?.paymentId), String(positivePayment._id));

  // Admin later reduces amount so positivePayment's netAmountDueSatang becomes 0 while status remains "unpaid"
  await PaymentModel.updateOne(
    { _id: positivePayment._id },
    { $set: { originalAmountSatang: 2_000, balanceAppliedSatang: 2_000, netAmountDueSatang: 0 } },
  );

  let sendCount = 0;
  const workerRes = await processNotificationQueue({
    groupId: TEST_GROUP_ID,
    send: async () => {
      sendCount++;
      return { id: "unexpected" };
    },
  });
  assert.equal(workerRes.cancelled, 1);
  assert.equal(workerRes.sent, 0);
  assert.equal(sendCount, 0);

  const cancelledJob = await NotificationJobModel.findById(queuedJobs[0]!._id).lean();
  assert.equal(cancelledJob?.status, "cancelled");
});

test("[P1] retry intent persists atomically with user link and recovers even if process stops before immediate backfill", async () => {
  await CohortGroupModel.updateOne(
    { _id: TEST_GROUP_ID },
    { $set: { status: "active" } },
  );
  await AppSettingsModel.findOneAndUpdate(
    { _id: APP_SETTINGS_ID },
    { $set: { billRetroactivelyOnMemberLink: true } },
    { upsert: true },
  );

  const existingCollection = await CollectionModel.create({
    groupId: TEST_GROUP_ID,
    type: "urgent",
    title: "Pre-existing Urgent Bill",
    amountPerMemberSatang: 8_500,
    dueDate: new Date(Date.now() + 7 * 86_400_000),
    status: "active",
    memberSnapshot: [],
  });

  const user = await UserModel.create({
    googleId: `google-crash-${new mongoose.Types.ObjectId()}`,
    email: `crash-link-${Date.now()}@ubu.ac.th`,
    name: "Unlinked Active Member",
    status: "active",
    groupId: null,
    studentRecordId: null,
  });
  const studentRecord = await StudentRecordModel.create({
    studentId: "65114549876",
    fullName: "Unlinked Active Member",
    groupId: TEST_GROUP_ID,
    status: "available",
  });

  const linkedAt = new Date(Date.now() + 1_000);
  const linkRes = await linkStudentRecord(String(user._id), String(studentRecord._id), {
    retroactiveBilling: {
      source: "admin_link",
      actor: { userId: String(new mongoose.Types.ObjectId()), email: "super@ubu.ac.th" },
      now: () => linkedAt,
    },
  });
  assert.equal(linkRes.ok, true);
  assert.ok(linkRes.pendingRetroactiveBilling);

  // Process stops immediately after activation/link — before runPreparedRetroactiveBilling runs
  const savedUser = await UserModel.findById(user._id).lean();
  assert.ok(savedUser?.pendingRetroactiveBilling);
  assert.equal(await PaymentModel.countDocuments({ groupId: TEST_GROUP_ID, userId: user._id }), 0);

  const recovery = await processPendingRetroactiveBillings({
    groupId: String(TEST_GROUP_ID),
    now: () => new Date(linkedAt.getTime() + 1_000),
  });
  assert.deepEqual(recovery, {
    attempted: 1,
    completed: 1,
    deferred: 0,
    paymentsCreated: 1,
  });

  const recoveredUser = await UserModel.findById(user._id).lean();
  assert.equal(recoveredUser?.pendingRetroactiveBilling, null);
  assert.equal(
    await PaymentModel.countDocuments({
      groupId: TEST_GROUP_ID,
      collectionId: existingCollection._id,
      userId: user._id,
    }),
    1,
  );
  assert.equal(await NotificationJobModel.countDocuments({ groupId: TEST_GROUP_ID }), 0);
});

test("[P2] recurring collection recovery skips automatic notices for backfilled members while keeping manual notify working", async () => {
  await CohortGroupModel.updateOne(
    { _id: TEST_GROUP_ID },
    { $set: { status: "active" } },
  );
  const cohort = await CohortGroupModel.findById(TEST_GROUP_ID).lean();
  await AppSettingsModel.findOneAndUpdate(
    { _id: APP_SETTINGS_ID },
    { $set: { billRetroactivelyOnMemberLink: true, automaticCyclesEnabled: true, emailSendingEnabled: true } },
    { upsert: true },
  );

  // memberA was in the original recurring snapshot when recovery stalled before creating its payment.
  // memberB completes full retroactive backfill first.
  // memberC had a simulated crash after backfill pushed snapshot (retroactive: true) before Payment creation.
  const { user: memberA, studentRecord: recA } = await seedCohortAndMember();
  const { user: memberB } = await seedCohortAndMember();
  const { user: memberC, studentRecord: recC } = await seedCohortAndMember();

  const windowStart = new Date(Date.now() - 60_000);
  const cycle = await BillingCycleModel.create({
    groupId: TEST_GROUP_ID,
    name: "Monthly Recurring Fee",
    collectionTitleTemplate: "Monthly Fee",
    amountSatang: 6_000,
    intervalDays: 30,
    startDate: windowStart,
    dueInDays: 7,
    nextRunAt: windowStart,
    active: true,
    createdBy: memberA._id,
  });

  const incompleteRecurring = await CollectionModel.create({
    groupId: TEST_GROUP_ID,
    type: "recurring",
    billingCycleId: cycle._id,
    cycleRunKey: buildCycleRunKey(cycle._id, windowStart),
    title: "Monthly Fee",
    amountPerMemberSatang: 6_000,
    dueDate: new Date(Date.now() + 7 * 86_400_000),
    status: "active",
    memberSnapshot: [
      {
        userId: memberA._id,
        studentRecordId: recA._id,
        studentId: recA.studentId,
        name: memberA.name,
        retroactive: false,
      },
    ],
  });

  // Backfill memberB normally (adds snapshot entry with retroactive: true + payment with retroactive: true)
  const backfillB = await backfillMemberRetroactiveCollections({
    userId: memberB._id,
    groupId: TEST_GROUP_ID,
    source: "self_onboarding",
  });
  assert.equal(backfillB.paymentsCreated, 1);

  // Simulate memberC pushed into snapshot by backfill with retroactive: true, before Payment creation
  await CollectionModel.updateOne(
    { _id: incompleteRecurring._id },
    {
      $push: {
        memberSnapshot: {
          userId: memberC._id,
          studentRecordId: recC._id,
          studentId: recC.studentId,
          name: memberC.name,
          retroactive: true,
        },
      },
    },
  );

  // Resume incomplete recurring collection via runDueCycles
  const runResult = await runDueCycles(null, { groupId: String(TEST_GROUP_ID) });
  assert.equal(runResult.collectionsCreated, 0);

  const [paymentA, paymentB, paymentC] = await Promise.all([
    PaymentModel.findOne({ collectionId: incompleteRecurring._id, userId: memberA._id }).lean(),
    PaymentModel.findOne({ collectionId: incompleteRecurring._id, userId: memberB._id }).lean(),
    PaymentModel.findOne({ collectionId: incompleteRecurring._id, userId: memberC._id }).lean(),
  ]);
  assert.ok(paymentA);
  assert.ok(paymentB);
  assert.ok(paymentC);
  assert.equal(paymentA.retroactive, false);
  assert.equal(paymentB.retroactive, true);
  assert.equal(paymentC.retroactive, true);

  // Only original memberA got an automatic notice; backfilled memberB & memberC got zero
  const autoJobs = await NotificationJobModel.find({
    groupId: TEST_GROUP_ID,
    collectionId: incompleteRecurring._id,
    type: "collection_notice",
  }).lean();
  assert.equal(autoJobs.length, 1);
  assert.equal(String(autoJobs[0]?.recipientUserId), String(memberA._id));

  // Admin clicking notify-unpaid still sends manual notices to memberB & memberC
  const handler = createNotifyUnpaidPost({
    authorize: async () => ({
      user: {
        id: String(new mongoose.Types.ObjectId()),
        email: "admin@ubu.ac.th",
        name: "Cohort Admin",
        groupId: String(TEST_GROUP_ID),
        role: "admin",
        isGroupAdmin: true,
        isSuperAdmin: false,
        status: "active",
        studentRecordId: String(new mongoose.Types.ObjectId()),
      },
      cohort: cohort!,
      cohortCode: cohort!.cohortCode,
      groupId: String(TEST_GROUP_ID),
    }),
  });
  const manualRes = await handler(
    new Request(
      `http://localhost/api/admin/${cohort!.cohortCode}/collections/${incompleteRecurring._id}/notify-unpaid`,
      { method: "POST" },
    ),
    { params: Promise.resolve({ cohort: cohort!.cohortCode, collectionId: String(incompleteRecurring._id) }) },
  );
  assert.equal(manualRes.status, 200);
  assert.deepEqual(await manualRes.json(), { ok: true, queued: 2, skipped: 1 });

  const totalJobs = await NotificationJobModel.find({
    groupId: TEST_GROUP_ID,
    collectionId: incompleteRecurring._id,
    type: "collection_notice",
  }).lean();
  assert.equal(
    new Set(totalJobs.map((j) => String(j.recipientUserId))).size,
    3,
  );
});

test("[P1] failed settings lookup before linkStudentRecord claim does not strand StudentRecord and retrying link succeeds", async () => {
  await CohortGroupModel.updateOne(
    { _id: TEST_GROUP_ID },
    { $set: { status: "active" } },
  );
  await AppSettingsModel.findOneAndUpdate(
    { _id: APP_SETTINGS_ID },
    { $set: { billRetroactivelyOnMemberLink: true } },
    { upsert: true },
  );

  const existingCollection = await CollectionModel.create({
    groupId: TEST_GROUP_ID,
    type: "urgent",
    title: "Pre-claim Failure Urgent Bill",
    amountPerMemberSatang: 7_500,
    dueDate: new Date(Date.now() + 7 * 86_400_000),
    status: "active",
    memberSnapshot: [],
  });

  const user = await UserModel.create({
    googleId: `google-retry-${new mongoose.Types.ObjectId()}`,
    email: `retry-link-${Date.now()}@ubu.ac.th`,
    name: "Retry Link Member",
    status: "active",
    groupId: null,
    studentRecordId: null,
  });
  const studentRecord = await StudentRecordModel.create({
    studentId: "65114549888",
    fullName: "Retry Link Member",
    groupId: TEST_GROUP_ID,
    status: "available",
  });

  const actor = { userId: String(new mongoose.Types.ObjectId()), email: "super@ubu.ac.th" };

  // First attempt fails while reading retroactive billing setting
  await assert.rejects(
    () =>
      linkStudentRecord(String(user._id), String(studentRecord._id), {
        retroactiveBilling: {
          source: "admin_link",
          actor,
          isRetroactiveBillingEnabled: async () => {
            throw new Error("transient settings lookup failure");
          },
        },
      }),
    /transient settings lookup failure/,
  );

  // StudentRecord remains unlinked & available, and User remains unlinked
  const afterFailureRecord = await StudentRecordModel.findById(studentRecord._id).lean();
  const afterFailureUser = await UserModel.findById(user._id).lean();
  assert.equal(afterFailureRecord?.status, "available");
  assert.equal(afterFailureRecord?.linkedUserId, null);
  assert.equal(afterFailureUser?.studentRecordId, null);
  assert.equal(afterFailureUser?.pendingRetroactiveBilling, null);

  // Second attempt succeeds cleanly and atomically persists pendingRetroactiveBilling
  const retryAt = new Date(Date.now() + 2_000);
  const retryRes = await linkStudentRecord(String(user._id), String(studentRecord._id), {
    retroactiveBilling: {
      source: "admin_link",
      actor,
      now: () => retryAt,
    },
  });
  assert.equal(retryRes.ok, true);
  assert.ok(retryRes.pendingRetroactiveBilling);

  const afterRetryRecord = await StudentRecordModel.findById(studentRecord._id).lean();
  const afterRetryUser = await UserModel.findById(user._id).lean();
  assert.equal(afterRetryRecord?.status, "linked");
  assert.equal(String(afterRetryRecord?.linkedUserId), String(user._id));
  assert.equal(String(afterRetryUser?.studentRecordId), String(studentRecord._id));
  assert.ok(afterRetryUser?.pendingRetroactiveBilling);

  const recovery = await processPendingRetroactiveBillings({
    groupId: String(TEST_GROUP_ID),
    now: () => new Date(retryAt.getTime() + 1_000),
  });
  assert.deepEqual(recovery, {
    attempted: 1,
    completed: 1,
    deferred: 0,
    paymentsCreated: 1,
  });
  assert.equal(
    await PaymentModel.countDocuments({
      groupId: TEST_GROUP_ID,
      collectionId: existingCollection._id,
      userId: user._id,
    }),
    1,
  );
  assert.equal(await NotificationJobModel.countDocuments({ groupId: TEST_GROUP_ID }), 0);
});

test("[P1] linkStudentRecord retains StudentRecord claim when user update applies in MongoDB but throws before acknowledgement", async () => {
  await CohortGroupModel.updateOne(
    { _id: TEST_GROUP_ID },
    { $set: { status: "active" } },
  );
  await AppSettingsModel.findOneAndUpdate(
    { _id: APP_SETTINGS_ID },
    { $set: { billRetroactivelyOnMemberLink: true } },
    { upsert: true },
  );

  const user = await UserModel.create({
    googleId: `google-drop-${new mongoose.Types.ObjectId()}`,
    email: `drop-ack-${Date.now()}@ubu.ac.th`,
    name: "Drop Ack User",
    status: "active",
    groupId: null,
    studentRecordId: null,
  });
  const otherUser = await UserModel.create({
    googleId: `google-other-${new mongoose.Types.ObjectId()}`,
    email: `other-user-${Date.now()}@ubu.ac.th`,
    name: "Other User",
    status: "active",
    groupId: null,
    studentRecordId: null,
  });
  const studentRecord = await StudentRecordModel.create({
    studentId: "65114549899",
    fullName: "Drop Ack User",
    groupId: TEST_GROUP_ID,
    status: "available",
  });

  const originalFindOneAndUpdate = UserModel.findOneAndUpdate;
  UserModel.findOneAndUpdate = (async function (...args: unknown[]) {
    // Apply the real conditional user write in MongoDB, then simulate a lost acknowledgement
    await (originalFindOneAndUpdate as (...a: unknown[]) => Promise<unknown>).apply(UserModel, args);
    throw new Error("connection dropped before acknowledgement");
  }) as typeof UserModel.findOneAndUpdate;

  try {
    await assert.rejects(
      () =>
        linkStudentRecord(String(user._id), String(studentRecord._id), {
          retroactiveBilling: {
            source: "admin_link",
            actor: { userId: String(new mongoose.Types.ObjectId()), email: "super@ubu.ac.th" },
          },
        }),
      /connection dropped before acknowledgement/,
    );
  } finally {
    UserModel.findOneAndUpdate = originalFindOneAndUpdate;
  }

  // Claim must be retained because User.studentRecordId already points to this record
  const persistedRecord = await StudentRecordModel.findById(studentRecord._id).lean();
  const persistedUser = await UserModel.findById(user._id).lean();
  assert.equal(persistedRecord?.status, "linked");
  assert.equal(String(persistedRecord?.linkedUserId), String(user._id));
  assert.equal(String(persistedUser?.studentRecordId), String(studentRecord._id));
  assert.ok(persistedUser?.pendingRetroactiveBilling);

  // Another user must NOT be able to claim the same student record
  const stealAttempt = await linkStudentRecord(String(otherUser._id), String(studentRecord._id), {
    retroactiveBilling: {
      source: "admin_link",
      actor: { userId: String(new mongoose.Types.ObjectId()), email: "super@ubu.ac.th" },
    },
  });
  assert.deepEqual(stealAttempt, { ok: false, error: "student-record-unavailable" });
});
