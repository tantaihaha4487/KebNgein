import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { approvePayment, recoverPendingApproval, recoverPendingApprovals } from "@/lib/billing/approve-payment";
import { AuditLogModel, CollectionModel, MemberBalanceLedgerModel, NotificationJobModel, PaymentModel, SlipSubmissionModel, UserModel } from "@/lib/db/models";
import { clearCollections, connectTestDb, disconnectTestDb, TEST_GROUP_ID } from "../setup/test-db";

describe("approval interruption recovery", () => {
  before(connectTestDb);
  after(disconnectTestDb);
  beforeEach(() => clearCollections("users", "collections", "payments", "slipsubmissions", "memberbalanceledgers", "auditlogs", "notificationjobs"));
  async function fixture(paidAmountSatang = 15000) {
    const id = new mongoose.Types.ObjectId();
    const studentRecordId = new mongoose.Types.ObjectId();
    const user = await UserModel.create({ groupId: TEST_GROUP_ID, googleId: `approval-${id}`, email: `approval-${id}@ubu.ac.th`, name: "fixture", status: "active", studentRecordId });
    const collection = await CollectionModel.create({ groupId: TEST_GROUP_ID, type: "urgent", title: "fixture", amountPerMemberSatang: 10000, dueDate: new Date("2026-12-31"), memberSnapshot: [] });
    const payment = await PaymentModel.create({ groupId: TEST_GROUP_ID, collectionId: collection._id, userId: user._id, studentRecordId, originalAmountSatang: 10000, netAmountDueSatang: 10000, status: "pending_review" });
    const slip = await SlipSubmissionModel.create({ groupId: TEST_GROUP_ID, paymentId: payment._id, userId: user._id, gridfsFileId: new mongoose.Types.ObjectId(), fileHash: "fixture", mimeType: "image/png", fileSize: 1, submittedPaidAmountSatang: paidAmountSatang, qrTransaction: { bankCode: "004", referenceId: String(id) } });
    await PaymentModel.updateOne({ _id: payment._id }, { $set: { activeSlipSubmissionId: slip._id } });
    // An outstanding sibling keeps credit notices applicable without completing the collection.
    await PaymentModel.create({ groupId: TEST_GROUP_ID, collectionId: collection._id, userId: new mongoose.Types.ObjectId(), studentRecordId: new mongoose.Types.ObjectId(), originalAmountSatang: 10000, netAmountDueSatang: 10000 });
    const openCollection = await CollectionModel.create({ groupId: TEST_GROUP_ID, type: "urgent", title: "open", amountPerMemberSatang: 10000, dueDate: new Date("2026-12-31"), memberSnapshot: [] });
    await PaymentModel.create({ groupId: TEST_GROUP_ID, collectionId: openCollection._id, userId: user._id, studentRecordId, originalAmountSatang: 10000, netAmountDueSatang: 10000 });
    const input = { paymentId: payment._id, groupId: TEST_GROUP_ID, expectedSlipSubmissionId: slip._id, paidAmountSatang, correctedOcr: { amountBaht: 150, referenceId: "corrected" }, admin: { id: new mongoose.Types.ObjectId().toString(), email: "admin@ubu.ac.th" } };
    return { user, payment, slip, input };
  }
  async function assertRecovered(f: Awaited<ReturnType<typeof fixture>>, delta = 5000) {
    assert.equal((await PaymentModel.findById(f.payment._id).lean())?.pendingApproval, null);
    assert.equal((await UserModel.findById(f.user._id).lean())?.balanceSatang, delta);
    assert.equal(await MemberBalanceLedgerModel.countDocuments({ paymentId: f.payment._id }), delta === 0 ? 0 : 1);
    assert.equal(await AuditLogModel.countDocuments({ entityId: f.payment._id, action: "approved" }), 1);
    assert.equal((await SlipSubmissionModel.findById(f.slip._id).lean())?.adminCorrectedFields?.referenceId, "corrected");
  }

  test("failure before any balance write recovers credit and corrected OCR exactly once", async (t) => {
    const f = await fixture();
    const fault = t.mock.method(SlipSubmissionModel, "updateOne", () => { throw new Error("injected OCR outage"); });
    await assert.rejects(approvePayment(f.input), /injected OCR outage/);
    assert.equal((await PaymentModel.findById(f.payment._id).lean())?.status, "paid");
    assert.equal((await UserModel.findById(f.user._id).lean())?.balanceSatang, 0);
    fault.mock.restore();
    await Promise.all(Array.from({ length: 5 }, () => recoverPendingApproval(f.payment._id)));
    await assertRecovered(f);
    assert.equal(await NotificationJobModel.countDocuments({ type: "credit_available" }), 1);
  });

  test("ledger insertion interruption recovers both journals without a second credit", async (t) => {
    const f = await fixture();
    const fault = t.mock.method(MemberBalanceLedgerModel, "updateOne", () => { throw new Error("injected ledger outage"); });
    await assert.rejects(approvePayment(f.input), /injected ledger outage/);
    assert.equal((await UserModel.findById(f.user._id).lean())?.balanceSatang, 5000);
    fault.mock.restore();
    await Promise.all(Array.from({ length: 5 }, () => recoverPendingApproval(f.payment._id)));
    await assertRecovered(f);
  });

  test("an exact-amount approval retains and retries its failed audit", async (t) => {
    const f = await fixture(10000);
    const fault = t.mock.method(AuditLogModel, "updateOne", () => { throw new Error("injected audit outage"); });
    await assert.rejects(approvePayment(f.input), /injected audit outage/);
    fault.mock.restore();
    // A repeated request finishes the accepted intent while preserving the existing status response.
    const retry = await approvePayment(f.input);
    assert.equal(retry.ok, false);
    await assertRecovered(f, 0);
  });

  test("approval recovery also restores a failed collection-transition audit without another credit", async (t) => {
    const f = await fixture();
    await PaymentModel.deleteMany({ collectionId: f.payment.collectionId, _id: { $ne: f.payment._id } });
    const fault = t.mock.method(AuditLogModel, "updateOne", () => { throw new Error("injected completion audit outage"); });
    await assert.rejects(approvePayment(f.input), /injected completion audit outage/);
    assert.equal((await CollectionModel.findById(f.payment.collectionId).lean())?.status, "completed");
    assert.ok((await CollectionModel.findById(f.payment.collectionId).lean())?.pendingCompletionAudit);
    assert.ok((await PaymentModel.findById(f.payment._id).lean())?.pendingApproval);
    fault.mock.restore();
    await Promise.all(Array.from({ length: 5 }, () => recoverPendingApproval(f.payment._id)));
    await assertRecovered(f);
    assert.equal((await CollectionModel.findById(f.payment.collectionId).lean())?.pendingCompletionAudit, null);
    assert.equal(await AuditLogModel.countDocuments({ entityId: f.payment.collectionId, action: "completed" }), 1);
    assert.equal(await NotificationJobModel.countDocuments({ type: "credit_available" }), 1);
  });

  test("credit notification failure leaves intent and concurrent retries enqueue once", async (t) => {
    const f = await fixture();
    const fault = t.mock.method(NotificationJobModel, "updateOne", () => { throw new Error("injected queue outage"); });
    await assert.rejects(approvePayment(f.input), /injected queue outage/);
    assert.ok((await PaymentModel.findById(f.payment._id).lean())?.pendingApproval);
    fault.mock.restore();
    await Promise.all(Array.from({ length: 5 }, () => recoverPendingApproval(f.payment._id)));
    await assertRecovered(f);
    assert.equal(await NotificationJobModel.countDocuments({ type: "credit_available" }), 1);
  });

  test("crash after all effects before journal clear does not repeat them", async (t) => {
    const f = await fixture();
    const fault = t.mock.method(PaymentModel, "updateOne", () => { throw new Error("injected clear outage"); });
    await assert.rejects(approvePayment(f.input), /injected clear outage/);
    fault.mock.restore();
    await Promise.all(Array.from({ length: 5 }, () => recoverPendingApproval(f.payment._id)));
    await assertRecovered(f);
    assert.equal(await NotificationJobModel.countDocuments({ type: "credit_available" }), 1);
  });

  test("underpayment debit is recovered after a ledger outage", async (t) => {
    const f = await fixture(7000);
    const fault = t.mock.method(MemberBalanceLedgerModel, "updateOne", () => { throw new Error("injected ledger outage"); });
    await assert.rejects(approvePayment(f.input), /injected ledger outage/);
    fault.mock.restore();
    await recoverPendingApproval(f.payment._id);
    await assertRecovered(f, -3000);
    assert.equal(await NotificationJobModel.countDocuments({ type: "credit_available" }), 0);
  });

  test("scheduled recovery honors zero budget and completes an inactive owner's accepted approval", async (t) => {
    const f = await fixture();
    const fault = t.mock.method(SlipSubmissionModel, "updateOne", () => { throw new Error("injected OCR outage"); });
    await assert.rejects(approvePayment(f.input), /injected OCR outage/);
    fault.mock.restore();
    await UserModel.updateOne({ _id: f.user._id }, { $set: { status: "disabled" } });
    const skipped = await recoverPendingApprovals({ expired: () => true, remainingMs: () => 0 });
    assert.equal(skipped.attempted, 0);
    const result = await recoverPendingApprovals();
    assert.equal(result.recovered, 1);
    await assertRecovered(f);
    assert.equal(await NotificationJobModel.countDocuments({ type: "credit_available" }), 0);
  });
});
