import assert from "node:assert/strict";
import test, { after, before, beforeEach } from "node:test";
import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import { AuthorizationError } from "@/lib/auth/session";
import { createPaymentChannelsHandlers } from "@/app/api/admin/system/settings/payment-channels/handler";
import {
  AppSettingsModel,
  AuditLogModel,
  BillingCycleModel,
  CohortGroupModel,
  CollectionBatchModel,
  CollectionModel,
  NotificationJobModel,
  PaymentModel,
  StudentRecordModel,
  UserModel,
} from "@/lib/db/models";
import {
  archiveCohort,
  createCohort,
  previewArchiveCohort,
  renameCohort,
  unarchiveCohort,
} from "@/lib/cohorts/manage";
import { previewAcademicYearChange, setAcademicYear } from "@/lib/cohorts/academic-year";
import {
  appointSuperAdmin,
  demoteSuperAdmin,
  listGroupAdminMembers,
  listGroupAdmins,
  listSuperAdmins,
  setGroupAdmin,
} from "@/lib/admin-roles";
import { moveStudentToCohort, previewMoveStudent } from "@/lib/students/move-cohort";
import { BatchCreationError, createBatch, isBatchLocked, previewBatch } from "@/lib/batches/create-batch";
import { getTreasurySummary } from "@/lib/treasury/summary";
import { CohortServiceError } from "@/lib/cohorts/service-error";
import type { ServiceActor } from "@/lib/cohorts/service-types";
import { systemServiceError } from "@/app/api/admin/system/route-helpers";
import { reconcileEnvironmentSuperAdmin } from "@/lib/auth/super-admin-sync";
import { clearCollections, connectTestDb, disconnectTestDb, TEST_GROUP_ID } from "../setup/test-db";

before(async () => {
  await connectTestDb();
  // Unique-index rules (duplicate cohort code, one collection per batch cohort) are only
  // enforced once the indexes exist; autoIndex builds them asynchronously after a drop.
  await Promise.all([CohortGroupModel.syncIndexes(), CollectionModel.syncIndexes(), CollectionBatchModel.syncIndexes(), NotificationJobModel.syncIndexes()]);
});
after(disconnectTestDb);

beforeEach(async () => {
  await clearCollections(
    "users", "studentrecords", "cohortgroups", "appsettings", "auditlogs", "billingcycles",
    "collections", "payments", "collectionbatches", "memberbalanceledgers", "notificationjobs",
    "notificationlogs", "treasuryentries"
  );
  await CohortGroupModel.create({ _id: TEST_GROUP_ID, cohortCode: "65", status: "active" });
});

let userSequence = 0;
let studentSequence = 0;

async function makeUser(input: {
  email?: string;
  active?: boolean;
  verified?: boolean;
  superAdmin?: boolean;
  source?: "env" | "ui" | null;
  groupId?: mongoose.Types.ObjectId | string | null;
  studentRecordId?: mongoose.Types.ObjectId | string | null;
  balanceSatang?: number;
  groupAdmin?: boolean;
} = {}) {
  const sequence = ++userSequence;
  const email = input.email ?? `phase0b-${sequence}@ubu.ac.th`;
  return UserModel.create({
    googleId: `phase0b-${sequence}`,
    email,
    name: `สมาชิก ${sequence}`,
    emailVerified: input.verified ?? true,
    status: input.active === false ? "disabled" : "active",
    isSuperAdmin: input.superAdmin ?? false,
    superAdminSource: input.source ?? null,
    groupId: input.groupId ?? null,
    studentRecordId: input.studentRecordId ?? null,
    balanceSatang: input.balanceSatang ?? 0,
    isGroupAdmin: input.groupAdmin ?? false,
  });
}

function actor(user: { _id: mongoose.Types.ObjectId; email: string }): ServiceActor {
  return { id: String(user._id), email: user.email };
}

async function makeCohort(code: string, status: "active" | "archived" = "active") {
  return CohortGroupModel.create({ cohortCode: code, status });
}

async function makeMember(
  groupId: mongoose.Types.ObjectId | string,
  options: { studentCode?: string; balanceSatang?: number; groupAdmin?: boolean; suffix?: string } = {}
) {
  const sequence = ++studentSequence;
  const studentId = `${options.studentCode ?? "65"}${String(sequence).padStart(9, "0")}`;
  const record = await StudentRecordModel.create({
    studentId,
    fullName: `นักศึกษา ${sequence}`,
    groupId,
    status: "linked",
  });
  const user = await makeUser({
    email: `member-${options.suffix ?? sequence}@ubu.ac.th`,
    groupId,
    studentRecordId: record._id,
    balanceSatang: options.balanceSatang,
    groupAdmin: options.groupAdmin,
  });
  await StudentRecordModel.updateOne({ _id: record._id }, { $set: { linkedUserId: user._id } });
  return { record, user };
}

async function makePayment(
  userId: mongoose.Types.ObjectId,
  studentRecordId: mongoose.Types.ObjectId,
  groupId: mongoose.Types.ObjectId,
  status: "unpaid" | "rejected" | "pending_review"
) {
  const collection = await CollectionModel.create({
    groupId,
    type: "urgent",
    title: `รายการ ${status}`,
    reason: "ทดสอบ",
    amountPerMemberSatang: 1000,
    dueDate: new Date(Date.now() + 86_400_000),
    createdBy: userId,
    memberSnapshot: [],
  });
  return PaymentModel.create({
    groupId,
    collectionId: collection._id,
    userId,
    studentRecordId,
    originalAmountSatang: 1000,
    netAmountDueSatang: 1000,
    status,
  });
}

test("cohort create maps duplicate codes, rename audits, and archive pauses cycles without unarchive resuming them", async () => {
  const admin = await makeUser({ superAdmin: true, source: "ui" });
  const created = await createCohort({ cohortCode: "66", nickname: " รุ่นใหม่ " }, actor(admin));
  assert.equal(created.nickname, "รุ่นใหม่");
  await assert.rejects(createCohort({ cohortCode: "6x" }, actor(admin)), CohortServiceError);
  await assert.rejects(createCohort({ cohortCode: "66" }, actor(admin)), CohortServiceError);
  assert.equal((await renameCohort(String(created._id), " รุ่นพี่ ", actor(admin))).nickname, "รุ่นพี่");

  const cycle = await BillingCycleModel.create({
    groupId: created._id,
    name: "รอบเก็บเงิน",
    collectionTitleTemplate: "รายการ {cycleName}",
    amountSatang: 1000,
    intervalDays: 30,
    startDate: new Date(),
    nextRunAt: new Date(Date.now() + 86_400_000),
    createdBy: admin._id,
  });
  const preview = await previewArchiveCohort(String(created._id));
  assert.deepEqual(preview.activeCycles.map((row) => row.cycleId), [String(cycle._id)]);
  await archiveCohort(String(created._id), actor(admin));
  assert.equal((await BillingCycleModel.findById(cycle._id).lean())?.active, false);
  await unarchiveCohort(String(created._id), actor(admin));
  assert.equal((await CohortGroupModel.findById(created._id).lean())?.status, "active");
  assert.equal((await BillingCycleModel.findById(cycle._id).lean())?.active, false);
  assert.equal(await AuditLogModel.countDocuments({ category: "cohort", groupId: created._id }), 4);
});

test("academic year preview covers active cohorts and set accepts backward corrections within range", async () => {
  const admin = await makeUser({ superAdmin: true, source: "ui" });
  const cohort = await makeCohort("66");
  await makeCohort("67", "archived");
  await AppSettingsModel.findOneAndUpdate(
    { _id: "app-settings" },
    { $set: { currentAcademicYear: 2569 } },
    { upsert: true, returnDocument: "after" }
  );

  const preview = await previewAcademicYearChange(2570);
  const row = preview.find((item) => item.groupId === String(cohort._id));
  assert.deepEqual(row && [row.labelBefore, row.labelAfter], ["รุ่น 66 · ปี 4", "รุ่น 66 · ปี 5+"]);
  assert.equal(preview.some((item) => item.cohortCode === "67"), false);
  await setAcademicYear(2568, actor(admin));
  assert.equal((await AppSettingsModel.findById("app-settings").lean())?.currentAcademicYear, 2568);
  await assert.rejects(setAcademicYear(2701, actor(admin)), CohortServiceError);
  assert.equal(await AuditLogModel.countDocuments({ action: "academic_year_changed", groupId: null }), 1);
});

test("Super admin appointment enforces verified UBU accounts and demotion protects env, self, and the last admin", async () => {
  const admin = await makeUser({ superAdmin: true, source: "ui" });
  const target = await makeUser({ email: "appointed@ubu.ac.th" });
  const appointed = await appointSuperAdmin(String(target._id), actor(admin));
  assert.equal(appointed.superAdminSource, "ui");
  assert.equal((await listSuperAdmins()).length, 2);
  await demoteSuperAdmin(String(target._id), actor(admin));
  assert.equal((await UserModel.findById(target._id).lean())?.isSuperAdmin, false);

  const wrongDomain = await makeUser({ email: "outside@example.org" });
  await assert.rejects(appointSuperAdmin(String(wrongDomain._id), actor(admin)), CohortServiceError);
  const unverified = await makeUser({ email: "unverified@ubu.ac.th", verified: false });
  await assert.rejects(appointSuperAdmin(String(unverified._id), actor(admin)), CohortServiceError);

  const envAdmin = await makeUser({ superAdmin: true, source: "env" });
  await assert.rejects(demoteSuperAdmin(String(envAdmin._id), actor(admin)), /ADMIN_EMAILS/);
  await assert.rejects(demoteSuperAdmin(String(admin._id), actor(admin)), /ตนเอง/);
  await UserModel.updateMany({ isSuperAdmin: true }, { $set: { status: "disabled" } });
  const onlyOtherAdmin = await makeUser({ superAdmin: true, source: "ui" });
  const ordinaryCaller = await makeUser();
  await assert.rejects(demoteSuperAdmin(String(onlyOtherAdmin._id), actor(ordinaryCaller)), /อย่างน้อย 1/);
  assert.equal((await UserModel.findById(onlyOtherAdmin._id).lean())?.isSuperAdmin, true);
});

test("Super admin demotion service rules surface as 409 Thai API responses", async () => {
  const admin = await makeUser({ superAdmin: true, source: "ui" });
  const envAdmin = await makeUser({ superAdmin: true, source: "env" });
  for (const [targetId, expected] of [
    [String(admin._id), /ตนเอง/],
    [String(envAdmin._id), /ADMIN_EMAILS/],
  ] as const) {
    let failure: unknown;
    try {
      await demoteSuperAdmin(targetId, actor(admin));
    } catch (error) {
      failure = error;
    }
    assert.ok(failure instanceof CohortServiceError);
    const response = systemServiceError(failure);
    assert.ok(response);
    assert.equal(response.status, 409);
    assert.match((await response.json()).error, expected);
  }
});

test("concurrent demotions cannot remove both of the last two UI Super admins", async () => {
  const first = await makeUser({ superAdmin: true, source: "ui" });
  const second = await makeUser({ superAdmin: true, source: "ui" });
  const caller = await makeUser();
  const results = await Promise.allSettled([
    demoteSuperAdmin(String(first._id), actor(caller)),
    demoteSuperAdmin(String(second._id), actor(caller)),
  ]);
  const fulfilled = results.filter((result) => result.status === "fulfilled");
  assert.ok(fulfilled.length <= 1);
  assert.ok(await UserModel.countDocuments({ status: "active", isSuperAdmin: true, superAdminSource: { $in: ["env", "ui"] } }) >= 1);
});

test("environment reconciliation mirrors current addresses and handles legacy role fields", async () => {
  const user = await makeUser();
  await UserModel.collection.updateOne(
    { _id: user._id },
    { $unset: { isSuperAdmin: "", superAdminSource: "" } },
  );
  const legacy = await UserModel.findById(user._id).orFail().lean();
  const granted = await reconcileEnvironmentSuperAdmin(legacy, new Set([user.email]));
  assert.ok(granted);
  assert.equal(granted.isSuperAdmin, true);
  assert.equal(granted.superAdminSource, "env");

  const unlisted = await reconcileEnvironmentSuperAdmin(granted, new Set());
  assert.equal(unlisted?.isSuperAdmin, false);
  assert.equal(unlisted?.superAdminSource, null);
});

test("environment reconciliation respects newer UI role decisions and profile addresses", async () => {
  const administrator = await makeUser({ superAdmin: true, source: "ui" });
  const target = await makeUser();
  const beforeAppointment = await UserModel.findById(target._id).orFail().lean();

  await appointSuperAdmin(String(target._id), actor(administrator));
  const appointed = await reconcileEnvironmentSuperAdmin(beforeAppointment, new Set([target.email]));
  assert.equal(appointed?.superAdminSource, "ui");

  assert.ok(appointed);
  await demoteSuperAdmin(String(target._id), actor(administrator));
  await reconcileEnvironmentSuperAdmin(appointed, new Set());
  const demoted = await UserModel.findById(target._id).orFail().lean();
  assert.equal(demoted.isSuperAdmin, false);
  assert.equal(demoted.superAdminSource, null);

  await UserModel.updateOne({ _id: target._id }, { $set: { email: "updated-address@ubu.ac.th" } });
  const renamed = await reconcileEnvironmentSuperAdmin(demoted, new Set([target.email]));
  assert.equal(renamed?.email, "updated-address@ubu.ac.th");
  assert.equal(renamed?.isSuperAdmin, false);
  assert.equal(renamed?.superAdminSource, null);
});

test("Group admins must be active members and archived cohorts can retain reviewers", async () => {
  const archived = await makeCohort("66", "archived");
  const { user } = await makeMember(archived._id, { studentCode: "66" });
  const admin = await makeUser({ superAdmin: true, source: "ui" });
  await setGroupAdmin(String(user._id), true, actor(admin));
  assert.equal((await listGroupAdmins(String(archived._id))).length, 1);
  await setGroupAdmin(String(user._id), false, actor(admin));
  assert.equal((await listGroupAdmins(String(archived._id))).length, 0);

  const pending = await makeUser({ active: false, groupId: archived._id, studentRecordId: new mongoose.Types.ObjectId() });
  await assert.rejects(setGroupAdmin(String(pending._id), true, actor(admin)), CohortServiceError);
});

test("disabled roster entries remain visible for Group admin removal and cannot receive a new grant", async () => {
  const archived = await makeCohort("66", "archived");
  const other = await makeCohort("67");
  const { record, user } = await makeMember(archived._id, { studentCode: "66", groupAdmin: true });
  const admin = await makeUser({ superAdmin: true, source: "ui" });
  const userId = String(user._id);
  await StudentRecordModel.updateOne({ _id: record._id, groupId: archived._id }, { $set: { status: "disabled" } });

  const [listed] = await listGroupAdminMembers(String(archived._id));
  assert.equal(listed.id, userId);
  assert.equal(listed.isGroupAdmin, true);
  assert.equal(listed.canAppoint, false);
  assert.equal(listed.student?.status, "disabled");
  assert.deepEqual(await listGroupAdminMembers(String(other._id)), []);
  await assert.rejects(
    setGroupAdmin(userId, false, actor(admin), other._id),
    (error: unknown) => error instanceof CohortServiceError && error.status === 404,
  );
  await setGroupAdmin(userId, false, actor(admin), archived._id);
  await setGroupAdmin(userId, false, actor(admin), archived._id);
  assert.equal((await UserModel.findById(userId).orFail().lean()).isGroupAdmin, false);
  assert.equal(await AuditLogModel.countDocuments({ action: "group_admin_removed", entityId: user._id, groupId: archived._id }), 1);
  assert.deepEqual(await listGroupAdminMembers(String(archived._id)), []);
  await assert.rejects(setGroupAdmin(userId, true, actor(admin), archived._id), CohortServiceError);
});

test("student move preview blocks balance and open payments; a successful move clears Group admin", async () => {
  const old = await makeCohort("66");
  const target = await makeCohort("67");
  const archived = await makeCohort("68", "archived");
  const admin = await makeUser({ superAdmin: true, source: "ui" });
  const owing = await makeMember(old._id, { studentCode: "66", balanceSatang: 50 });
  assert.equal((await previewMoveStudent(String(owing.record._id), String(target._id))).allowed, false);
  await assert.rejects(moveStudentToCohort(String(owing.record._id), String(target._id), actor(admin)), /ยอดเครดิต/);

  const open = await makeMember(old._id, { studentCode: "66", suffix: "open" });
  await makePayment(open.user._id, open.record._id, old._id, "unpaid");
  await makePayment(open.user._id, open.record._id, old._id, "rejected");
  await makePayment(open.user._id, open.record._id, old._id, "pending_review");
  const openPreview = await previewMoveStudent(String(open.record._id), String(target._id));
  assert.equal(openPreview.blockers.openPayments.length, 3);
  assert.equal(openPreview.blockers.openPayments.some((payment) => payment.status === "pending_review"), true);
  await assert.rejects(moveStudentToCohort(String(open.record._id), String(target._id), actor(admin)), /รายการเก็บเงิน/);

  const invalidTarget = await makeMember(old._id, { studentCode: "66", suffix: "invalid-target" });
  assert.equal((await previewMoveStudent(String(invalidTarget.record._id), String(old._id))).allowed, false);
  await assert.rejects(previewMoveStudent(String(invalidTarget.record._id), String(archived._id)), CohortServiceError);

  const movable = await makeMember(old._id, { studentCode: "66", groupAdmin: true, suffix: "movable" });
  const movedRecord = await moveStudentToCohort(String(movable.record._id), String(target._id), actor(admin));
  const movedUser = await UserModel.findById(movable.user._id).lean();
  assert.equal(String(movedRecord.groupId), String(target._id));
  assert.equal(String(movedRecord.cohortOverrideGroupId), String(target._id));
  assert.equal(String(movedUser?.groupId), String(target._id));
  assert.equal(movedUser?.isGroupAdmin, false);
});

test("payments frozen in a cancelled collection do not block a student move", async () => {
  const old = await makeCohort("66");
  const target = await makeCohort("67");
  const admin = await makeUser({ superAdmin: true, source: "ui" });
  const member = await makeMember(old._id, { studentCode: "66", suffix: "cancelled" });
  const frozen = await makePayment(member.user._id, member.record._id, old._id, "unpaid");
  await CollectionModel.updateOne({ _id: frozen.collectionId }, { $set: { status: "cancelled" } });

  const preview = await previewMoveStudent(String(member.record._id), String(target._id));
  assert.equal(preview.blockers.openPayments.length, 0);
  assert.equal(preview.allowed, true);
  const moved = await moveStudentToCohort(String(member.record._id), String(target._id), actor(admin));
  assert.equal(String(moved.groupId), String(target._id));
});

test("unlinked student records can move and clear an override when returning to their prefix cohort", async () => {
  const old = await makeCohort("66");
  const admin = await makeUser({ superAdmin: true, source: "ui" });
  const record = await StudentRecordModel.create({
    studentId: "65000000001",
    fullName: "นักศึกษาที่ยังไม่เชื่อมบัญชี",
    groupId: old._id,
    cohortOverrideGroupId: old._id,
  });
  assert.equal((await previewMoveStudent(String(record._id), String(TEST_GROUP_ID))).allowed, true);
  const moved = await moveStudentToCohort(String(record._id), String(TEST_GROUP_ID), actor(admin));
  assert.equal(String(moved.groupId), String(TEST_GROUP_ID));
  assert.equal(moved.cohortOverrideGroupId, null);
});

test("batch preview totals eligible members, excludes archived cohorts, retries without duplicates, and separates cohort funds", async () => {
  const first = await makeCohort("66");
  const second = await makeCohort("67");
  const archived = await makeCohort("68", "archived");
  await makeMember(first._id, { studentCode: "66", suffix: "batch-a1" });
  await makeMember(first._id, { studentCode: "66", suffix: "batch-a2" });
  await makeMember(second._id, { studentCode: "67", suffix: "batch-b1" });
  await Promise.all([first, second].map((cohort, index) => CohortGroupModel.updateOne(
    { _id: cohort._id },
    { $set: {
      "settings.bankTransferEnabled": true,
      "settings.bankName": "ธนาคารกสิกรไทย",
      "settings.bankAccountName": `บัญชีรุ่น ${cohort.cohortCode}`,
      "settings.bankAccountNumber": `123456789${index}`,
    } },
  )));

  const input = {
    title: "กิจกรรมคณะ",
    reason: "ค่าใช้จ่ายกิจกรรม",
    amountPerMemberSatang: 1250,
    dueDate: new Date(Date.now() + 86_400_000),
    groupIds: [String(first._id), String(second._id)],
  };
  const preview = await previewBatch(input);
  assert.deepEqual(preview.cohorts.map((cohort) => cohort.memberCount), [2, 1]);
  assert.deepEqual(preview.cohorts.map((cohort) => cohort.expectedTotalSatang), [2500, 1250]);
  assert.equal(preview.grandTotalSatang, 3750);
  assert.equal((await previewBatch({ ...input, groupIds: undefined })).cohorts.some((cohort) => cohort.cohortCode === "68"), false);
  await assert.rejects(previewBatch({ ...input, groupIds: [String(archived._id)] }), CohortServiceError);

  const admin = await makeUser({ superAdmin: true, source: "ui" });
  assert.ok(preview.destinationHash);
  const created = await createBatch({ ...input, destinationHash: preview.destinationHash, requestId: randomUUID() }, actor(admin));
  assert.equal(created.collectionIds.length, 2);
  const retried = await createBatch({ ...input, batchId: created.batchId }, actor(admin));
  assert.equal(retried.collectionIds.length, 2);
  assert.equal(retried.createdCollectionIds.length, 0);
  assert.equal(retried.skippedCollectionIds.length, 2);
  assert.equal(await CollectionBatchModel.countDocuments({ _id: created.batchId }), 1);
  assert.equal(await CollectionModel.countDocuments({ batchId: created.batchId }), 2);

  for (const collectionId of created.collectionIds) {
    const collection = await CollectionModel.findById(collectionId).lean();
    assert.ok(collection && isBatchLocked(collection));
    assert.equal(collection.paymentDestination?.source, "cohort");
    const payments = await PaymentModel.find({ collectionId }).lean();
    assert.ok(payments.length > 0);
    assert.ok(payments.every((payment) => String(payment.groupId) === String(collection?.groupId)));
    await PaymentModel.updateMany({ collectionId }, { $set: { status: "paid", paidAmountSatang: 1250 } });
  }
  assert.equal((await getTreasurySummary(String(first._id))).collectedSatang, 2500);
  assert.equal((await getTreasurySummary(String(second._id))).collectedSatang, 1250);
  assert.equal(isBatchLocked({ batchId: null }), false);
  assert.equal(await AuditLogModel.countDocuments({ action: "batch_collection_created" }), 2);
});

const centralAccount = {
  bankTransferEnabled: true,
  bankName: "ธนาคารกสิกรไทย",
  bankAccountName: "บัญชีกลางทดสอบ",
  bankAccountNumber: "1234567890",
};

test("central account API validates, rejects non-super admins, and masks settings audit", async () => {
  const url = "http://localhost/api/admin/system/settings/payment-channels";
  const patch = (data: unknown) => new Request(url, {
    method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(data),
  });
  const denied = createPaymentChannelsHandlers({
    authorize: async () => { throw new AuthorizationError("forbidden", 403); },
  });
  assert.equal((await denied.GET(new Request(url))).status, 403);
  assert.equal((await denied.PATCH(patch({ settingsRevision: 0, ...centralAccount }))).status, 403);
  const admin = await makeUser({ superAdmin: true, source: "ui" });
  const handlers = createPaymentChannelsHandlers({
    authorize: async () => ({
      id: String(admin._id), email: admin.email, name: admin.name, role: "admin",
      groupId: null, studentRecordId: null, status: "active", isSuperAdmin: true, isGroupAdmin: false,
    }),
  });
  assert.equal((await handlers.PATCH(patch({ settingsRevision: 0, bankTransferEnabled: true }))).status, 400);
  const saved = await handlers.PATCH(patch({ settingsRevision: 0, ...centralAccount }));
  assert.equal(saved.status, 200);
  assert.equal((await saved.json()).settingsRevision, 1);
  assert.equal((await handlers.PATCH(patch({ settingsRevision: 0, bankTransferEnabled: false }))).status, 409);
  const audits = await AuditLogModel.find({ groupId: null, category: "settings" }).lean();
  assert.ok(audits.length > 0);
  assert.doesNotMatch(JSON.stringify(audits), /1234567890/);
});

test("batch retry resumes an interrupted cohort with the confirmed central account", async (t) => {
  const first = await makeCohort("68");
  const second = await makeCohort("69");
  await makeMember(first._id, { studentCode: "68", suffix: "retry-first" });
  await makeMember(second._id, { studentCode: "69", suffix: "retry-second" });
  await AppSettingsModel.create({ paymentChannels: centralAccount });
  const admin = await makeUser({ superAdmin: true, source: "ui" });
  const input = {
    title: "กิจกรรมข้ามรุ่น",
    reason: "ทดสอบออกบิลต่อ",
    amountPerMemberSatang: 100,
    dueDate: new Date(),
    groupIds: [String(first._id), String(second._id)],
    paymentDestinationSource: "system_default" as const,
    requestId: randomUUID(),
  };
  const stale = await previewBatch(input);
  assert.ok(stale.destinationHash);
  assert.deepEqual(stale.cohorts.map(({ paymentDestination }) => paymentDestination.channels[0]?.maskedIdentifier), ["••••7890", "••••7890"]);
  await AppSettingsModel.updateOne({}, { $set: { "paymentChannels.bankAccountName": "บัญชีกลางใหม่" } });
  await assert.rejects(createBatch({ ...input, destinationHash: stale.destinationHash }, actor(admin)), { code: "PAYMENT_DESTINATION_CHANGED" });
  assert.equal(await CollectionBatchModel.countDocuments(), 0);
  const { destinationHash } = await previewBatch(input);

  const originalCreate = PaymentModel.create.bind(PaymentModel);
  const mock = t.mock.method(PaymentModel, "create", ((document: { groupId?: unknown }) => {
    if (String(document.groupId) === String(second._id)) throw new Error("temporary payment write failure");
    return originalCreate(document);
  }) as typeof PaymentModel.create);
  await assert.rejects(createBatch({ ...input, destinationHash }, actor(admin)), BatchCreationError);
  mock.mock.restore();
  assert.equal(await CollectionModel.countDocuments({}), 2);
  assert.equal(await PaymentModel.countDocuments({ groupId: second._id }), 0);

  await AppSettingsModel.updateOne({}, { $set: { "paymentChannels.bankAccountNumber": "1000001234" } });
  // The caller only has the original request key, since it did not receive the first response.
  const resumed = await createBatch({ ...input, destinationHash }, actor(admin));
  assert.equal(resumed.collectionIds.length, 2);
  assert.equal(await CollectionBatchModel.countDocuments({}), 1);
  assert.equal(await CollectionModel.countDocuments({}), 2);
  assert.equal(await PaymentModel.countDocuments({}), 2);
  assert.equal(await NotificationJobModel.countDocuments({ type: "collection_notice" }), 2);
  const recovered = await CollectionModel.findOne({ groupId: second._id }).lean();
  assert.equal(recovered?.paymentDestination?.bankAccountNumber, centralAccount.bankAccountNumber);
});
