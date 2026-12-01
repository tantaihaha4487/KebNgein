import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test, { after, before, beforeEach } from "node:test";
import mongoose from "mongoose";
import { createMemberSlipPost } from "@/app/api/member/payments/[paymentId]/slip/handler";
import { apiMemberPaymentsPaymentIdSlipRouteMessages as messages } from "@/i18n/messages/th/payments/api-member";
import { processSlipUploadEffects } from "@/lib/billing/slip-upload-outbox";
import { AuditLogModel, CollectionModel, NotificationJobModel, PaymentModel, SlipSubmissionModel, UserModel } from "@/lib/db/models";
import { downloadSlipFile } from "@/lib/storage/gridfs";
import { MAX_SLIP_UPLOADS_PER_REVIEW } from "@/lib/validation/slip-review-limit";
import { clearCollections, connectTestDb, disconnectTestDb, TEST_GROUP_ID } from "../setup/test-db";

before(connectTestDb);
after(disconnectTestDb);
beforeEach(async () => {
  await clearCollections("collections", "payments", "slipsubmissions", "users", "notificationjobs", "auditlogs");
  const db = mongoose.connection.db!;
  await db.collection("slips.files").deleteMany({});
  await db.collection("slips.chunks").deleteMany({});
});

async function fixture() {
  const studentRecordId = new mongoose.Types.ObjectId();
  const member = await UserModel.create({
    googleId: "slip-route-member",
    email: "slip-route-member@ubu.ac.th",
    name: "Test member",
    groupId: TEST_GROUP_ID,
    status: "active",
    studentRecordId,
  });
  await UserModel.create({
    googleId: "slip-route-admin",
    email: "slip-route-admin@ubu.ac.th",
    name: "Test group admin",
    groupId: TEST_GROUP_ID,
    status: "active",
    isGroupAdmin: true,
  });
  const collection = await CollectionModel.create({
    groupId: TEST_GROUP_ID,
    type: "urgent",
    title: "Slip upload fixture",
    amountPerMemberSatang: 10_000,
    dueDate: new Date(),
    status: "active",
  });
  const payment = await PaymentModel.create({
    groupId: TEST_GROUP_ID,
    collectionId: collection._id,
    userId: member._id,
    studentRecordId,
    originalAmountSatang: 10_000,
    netAmountDueSatang: 10_000,
  });
  const post = createMemberSlipPost(async () => ({
    id: String(member._id),
    email: member.email,
    name: member.name,
    groupId: String(TEST_GROUP_ID),
    role: "member",
    isGroupAdmin: false,
    isSuperAdmin: false,
    status: "active",
    studentRecordId: String(studentRecordId),
  }));
  const params = Promise.resolve({ paymentId: String(payment._id) });
  const url = `http://localhost/api/member/payments/${payment._id}/slip`;
  const png = new Uint8Array(await readFile(new URL("../../src/app/icon.png", import.meta.url)));
  function request() {
    const form = new FormData();
    form.set("file", new File([png], "fixture.png", { type: "image/png" }));
    form.set("paidAmountBaht", "100");
    form.set("ocrReferenceId", "fixture-reference");
    return new Request(url, { method: "POST", body: form });
  }
  return { payment, collection, request, submit: (input: Request = request()) => post(input, { params }) };
}

test("pending replacements keep history and admin duplicate flags without adding notice jobs", async () => {
  const { payment, submit } = await fixture();
  const initial = await submit();
  assert.equal(initial.status, 200);
  const first = await initial.json();
  const replacement = await submit();
  assert.equal(replacement.status, 200);
  const latest = await replacement.json();
  assert.deepEqual(latest, { ok: true, slipSubmissionId: latest.slipSubmissionId });

  const scope = { groupId: TEST_GROUP_ID, paymentId: payment._id };
  const row = await PaymentModel.findOne({ _id: payment._id, groupId: TEST_GROUP_ID }).lean();
  assert.equal(row?.pendingSlipReview?.uploadCount, 2);
  assert.equal(String(row?.pendingSlipReview?.initialSlipSubmissionId), first.slipSubmissionId);
  assert.deepEqual(row?.duplicateWarning, { imageHash: true, referenceId: true });
  const previous = await SlipSubmissionModel.findOne({ ...scope, _id: first.slipSubmissionId }).lean();
  assert.ok(previous);
  assert.equal(String(previous.supersededBy), latest.slipSubmissionId);
  assert.ok(await downloadSlipFile(previous.gridfsFileId));
  const jobs = await NotificationJobModel.find({ ...scope, type: "admin_slip_submitted" }).lean();
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].templateData.reviewWindowId, first.slipSubmissionId);

  // Simulate a completed rejection decision before the member submits again.
  await PaymentModel.updateOne({ _id: payment._id, groupId: TEST_GROUP_ID }, {
    $set: { status: "rejected" },
    $inc: { mutationRevision: 1 },
  });
  const resubmission = await submit();
  assert.equal(resubmission.status, 200);
  const next = await resubmission.json();
  const reopened = await PaymentModel.findOne({ _id: payment._id, groupId: TEST_GROUP_ID }).lean();
  assert.equal(reopened?.pendingSlipReview?.uploadCount, 1);
  assert.equal(String(reopened?.pendingSlipReview?.initialSlipSubmissionId), next.slipSubmissionId);
  assert.equal(await NotificationJobModel.countDocuments({ ...scope, type: "admin_slip_submitted" }), 2);
});

test("concurrent slip writes cannot consume the same remaining review slot", async () => {
  const { payment, request, submit } = await fixture();
  assert.equal((await submit()).status, 200);
  await PaymentModel.updateOne({ _id: payment._id, groupId: TEST_GROUP_ID }, {
    $set: { "pendingSlipReview.uploadCount": MAX_SLIP_UPLOADS_PER_REVIEW - 1 },
  });
  const results = await Promise.all([submit(), submit()]);
  assert.deepEqual(results.map((response) => response.status).sort(), [200, 409]);

  const atLimit = request();
  const blocked = await submit(atLimit);
  assert.equal(blocked.status, 409);
  assert.equal(atLimit.bodyUsed, false);
  assert.deepEqual(await blocked.json(), { error: messages.reviewUploadLimit });
  const row = await PaymentModel.findOne({ _id: payment._id, groupId: TEST_GROUP_ID }).lean();
  assert.equal(row?.pendingSlipReview?.uploadCount, MAX_SLIP_UPLOADS_PER_REVIEW);
  assert.equal(await SlipSubmissionModel.countDocuments({ groupId: TEST_GROUP_ID, paymentId: payment._id }), 2);
  assert.equal(await mongoose.connection.db!.collection("slips.files").countDocuments(), 2);
});

test("reading a slip does not hold a collection lease and a changed payment is rechecked", async () => {
  const { collection, payment, request, submit } = await fixture();
  const original = request();
  const body = new Uint8Array(await original.arrayBuffer());
  let leasesWhileReading: number | undefined;
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const row = await CollectionModel.findOne({ _id: collection._id, groupId: TEST_GROUP_ID }).lean();
      leasesWhileReading = row?.paymentLeases?.length;
      await PaymentModel.updateOne({ _id: payment._id, groupId: TEST_GROUP_ID }, { $inc: { mutationRevision: 1 } });
      controller.enqueue(body);
      controller.close();
    },
  }, { highWaterMark: 0 });
  const init: RequestInit & { duplex: "half" } = {
    method: original.method,
    headers: original.headers,
    body: stream,
    duplex: "half",
  };
  const result = await submit(new Request(original.url, init));
  assert.equal(leasesWhileReading, 0);
  assert.equal(result.status, 409);
  assert.equal(await SlipSubmissionModel.countDocuments({ groupId: TEST_GROUP_ID, paymentId: payment._id }), 0);
  assert.equal(await mongoose.connection.db!.collection("slips.files").countDocuments(), 0);
});

test("the scheduler recovers partial notice enqueue without a replacement or duplicate notification", async (t) => {
  const { payment, submit } = await fixture();
  const secondAdmin = await UserModel.create({
    googleId: "slip-route-second-admin",
    email: "slip-route-second-admin@ubu.ac.th",
    name: "Second group admin",
    groupId: TEST_GROUP_ID,
    status: "active",
    isGroupAdmin: true,
  });
  const updateJob = NotificationJobModel.updateOne;
  const fault = t.mock.method(NotificationJobModel, "updateOne", (...args: Parameters<typeof updateJob>) => {
    const filter = args[0] as { recipientUserId?: mongoose.Types.ObjectId };
    if (String(filter.recipientUserId) === String(secondAdmin._id)) {
      throw new Error("fixture notice write interrupted");
    }
    return updateJob.call(NotificationJobModel, ...args);
  });
  assert.equal((await submit()).status, 200);
  fault.mock.restore();

  const paymentScope = { _id: payment._id, groupId: TEST_GROUP_ID };
  const interrupted = await PaymentModel.findOne(paymentScope).lean();
  assert.equal(interrupted?.status, "pending_review");
  assert.equal(interrupted?.pendingSlipReview?.adminNoticeQueued, false);
  const jobScope = { groupId: TEST_GROUP_ID, paymentId: payment._id, type: "admin_slip_submitted" as const };
  const partial = await NotificationJobModel.find(jobScope).lean();
  assert.equal(partial.length, 1);
  await NotificationJobModel.updateOne({ ...jobScope, _id: partial[0]._id }, {
    $set: { status: "sent", attempts: 1, providerMessageId: "fixture-delivery" },
  });
  const delivered = await NotificationJobModel.findOne({ ...jobScope, _id: partial[0]._id }).lean();

  assert.deepEqual(await processSlipUploadEffects(new Date(Date.now() + 10 * 60_000)), { delivered: 1, deferred: 0 });
  const recovered = await PaymentModel.findOne(paymentScope).lean();
  assert.equal(recovered?.pendingSlipReview?.uploadCount, 1);
  assert.equal(recovered?.pendingSlipReview?.adminNoticeQueued, true);
  const jobs = await NotificationJobModel.find(jobScope).sort({ recipientEmail: 1 }).lean();
  assert.deepEqual(jobs.map((job) => job.recipientEmail), [
    "slip-route-admin@ubu.ac.th",
    "slip-route-second-admin@ubu.ac.th",
  ]);
  assert.deepEqual(jobs[0], delivered);
  assert.equal(jobs[1].status, "queued");
  assert.equal(jobs[1].templateData.reviewWindowId, String(interrupted?.pendingSlipReview?.initialSlipSubmissionId));

  assert.equal((await submit()).status, 200);
  assert.equal(await NotificationJobModel.countDocuments(jobScope), 2);
  assert.equal((await PaymentModel.findOne(paymentScope).lean())?.pendingSlipReview?.adminNoticeQueued, true);
});

test("a failed audit write does not fail a committed replacement and retry keeps one audit per slip", async (t) => {
  const { payment, submit } = await fixture();
  const first = await (await submit()).json();
  const fault = t.mock.method(AuditLogModel, "updateOne", () => {
    throw new Error("fixture audit write interrupted");
  });
  const response = await submit();
  fault.mock.restore();
  assert.equal(response.status, 200);
  const replacement = await response.json();
  const paymentScope = { _id: payment._id, groupId: TEST_GROUP_ID };
  const pending = await PaymentModel.findOne(paymentScope).select("+pendingSlipUploadEffects").lean();
  assert.equal(String(pending?.activeSlipSubmissionId), replacement.slipSubmissionId);
  assert.equal(pending?.pendingSlipReview?.uploadCount, 2);
  assert.ok(pending?.pendingSlipUploadEffects);
  const later = new Date(Date.now() + 10 * 60_000);
  assert.deepEqual(await processSlipUploadEffects(later), { delivered: 1, deferred: 0 });
  assert.deepEqual(await processSlipUploadEffects(later), { delivered: 0, deferred: 0 });
  assert.equal(await AuditLogModel.countDocuments({ _id: replacement.slipSubmissionId }), 1);
  const previous = await SlipSubmissionModel.findOne({ _id: first.slipSubmissionId, groupId: TEST_GROUP_ID }).lean();
  assert.equal(String(previous?.supersededBy), replacement.slipSubmissionId);
});

test("a legacy pending review does not enqueue notices when the member replaces its slip", async () => {
  const { payment, submit } = await fixture();
  assert.equal((await submit()).status, 200);
  const paymentScope = { _id: payment._id, groupId: TEST_GROUP_ID };
  await PaymentModel.updateOne(paymentScope, { $unset: { pendingSlipReview: 1 } });
  const jobScope = { groupId: TEST_GROUP_ID, paymentId: payment._id, type: "admin_slip_submitted" as const };
  const original = await NotificationJobModel.find(jobScope).lean();
  assert.equal(original.length, 1);

  assert.equal((await submit()).status, 200);
  const row = await PaymentModel.findOne(paymentScope).lean();
  assert.equal(row?.pendingSlipReview?.uploadCount, 2);
  assert.equal(row?.pendingSlipReview?.adminNoticeQueued, undefined);
  assert.deepEqual(await NotificationJobModel.find(jobScope).lean(), original);
});
