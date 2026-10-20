import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { connectTestDb, disconnectTestDb, clearCollections, TEST_GROUP_ID } from "../setup/test-db";
import {
  reconcileCollectionStatuses,
  recoverPendingCollectionCompletion,
  recoverPendingCollectionCompletions,
  syncCollectionCompletion,
} from "@/lib/billing/collection-completion";
import { AuditLogModel, CollectionModel, PaymentModel } from "@/lib/db/models";
import type { CollectionStatus, PaymentStatus } from "@/lib/constants";

describe("syncCollectionCompletion", () => {
  before(async () => {
    await connectTestDb();
  });

  after(async () => {
    await disconnectTestDb();
  });

  beforeEach(async () => {
    await clearCollections("collections", "payments", "auditlogs");
  });

  async function makeCollection(
    status: CollectionStatus = "active",
    memberSnapshot: {
      userId: mongoose.Types.ObjectId;
      studentRecordId: mongoose.Types.ObjectId;
      studentId: string;
      name: string;
    }[] = []
  ) {
    return CollectionModel.create({
      groupId: TEST_GROUP_ID,
      type: "urgent",
      title: "ค่ากิจกรรม",
      reason: "ทดสอบ",
      amountPerMemberSatang: 10000,
      dueDate: new Date("2026-12-31T00:00:00.000Z"),
      status,
      createdBy: null,
      memberSnapshot,
    });
  }

  async function makePayment(collectionId: mongoose.Types.ObjectId, status: PaymentStatus) {
    return PaymentModel.create({
      groupId: TEST_GROUP_ID,
      collectionId,
      userId: new mongoose.Types.ObjectId(),
      studentRecordId: new mongoose.Types.ObjectId(),
      originalAmountSatang: 10000,
      balanceAppliedSatang: 0,
      netAmountDueSatang: 10000,
      status,
    });
  }

  async function statusOf(collectionId: mongoose.Types.ObjectId): Promise<string> {
    const doc = await CollectionModel.findById(collectionId).lean();
    return doc!.status;
  }

  test("completes an active collection once every payment is settled", async () => {
    const collection = await makeCollection();
    await makePayment(collection._id, "paid");
    await makePayment(collection._id, "paid_by_credit");

    assert.equal(await syncCollectionCompletion(collection._id), "completed");
    assert.equal(await statusOf(collection._id), "completed");
  });

  test("leaves it active while any payment is still open", async () => {
    const collection = await makeCollection();
    await makePayment(collection._id, "paid");
    await makePayment(collection._id, "unpaid");

    assert.equal(await syncCollectionCompletion(collection._id), "unchanged");
    assert.equal(await statusOf(collection._id), "active");
  });

  // pending_review is waiting on an admin and rejected is waiting on the member — neither
  // is money in hand, so neither may complete the collection.
  for (const status of ["pending_review", "rejected"] as const) {
    test(`a ${status} payment keeps the collection active`, async () => {
      const collection = await makeCollection();
      await makePayment(collection._id, status);

      assert.equal(await syncCollectionCompletion(collection._id), "unchanged");
      assert.equal(await statusOf(collection._id), "active");
    });
  }

  test("reopens a completed collection when a payment goes back to open", async () => {
    const collection = await makeCollection("completed");
    const payment = await makePayment(collection._id, "paid");

    await PaymentModel.findByIdAndUpdate(payment._id, { $set: { status: "rejected" } });

    assert.equal(await syncCollectionCompletion(collection._id), "reopened");
    assert.equal(await statusOf(collection._id), "active");
  });

  test("is idempotent — a second sync reports unchanged and writes no second audit entry", async () => {
    const collection = await makeCollection();
    await makePayment(collection._id, "paid");

    assert.equal(await syncCollectionCompletion(collection._id), "completed");
    assert.equal(await syncCollectionCompletion(collection._id), "unchanged");

    const audits = await AuditLogModel.find({ entityType: "Collection", action: "completed" }).lean();
    assert.equal(audits.length, 1);
  });

  test("a collection with no payments yet is not completed", async () => {
    const collection = await makeCollection();
    assert.equal(await syncCollectionCompletion(collection._id), "unchanged");
    assert.equal(await statusOf(collection._id), "active");
  });

  test("does not complete until every snapshotted member has a payment", async () => {
    const snapshot = Array.from({ length: 3 }, (_, index) => ({
      userId: new mongoose.Types.ObjectId(),
      studentRecordId: new mongoose.Types.ObjectId(),
      studentId: `6600000000${index}`,
      name: `สมาชิก ${index}`,
    }));
    const collection = await makeCollection("active", snapshot);
    for (const member of snapshot.slice(0, 2)) {
      await PaymentModel.create({
        groupId: TEST_GROUP_ID,
        collectionId: collection._id,
        userId: member.userId,
        studentRecordId: member.studentRecordId,
        originalAmountSatang: 10000,
        balanceAppliedSatang: 0,
        netAmountDueSatang: 10000,
        status: "paid",
      });
    }

    assert.equal(await syncCollectionCompletion(collection._id), "unchanged");
    assert.equal(await statusOf(collection._id), "active");

    const last = snapshot[2];
    await PaymentModel.create({
      groupId: TEST_GROUP_ID,
      collectionId: collection._id,
      userId: last.userId,
      studentRecordId: last.studentRecordId,
      originalAmountSatang: 10000,
      balanceAppliedSatang: 0,
      netAmountDueSatang: 10000,
      status: "paid",
    });
    assert.equal(await syncCollectionCompletion(collection._id), "completed");
    assert.equal(await statusOf(collection._id), "completed");
  });

  test("cancelled collections are never touched", async () => {
    const collection = await makeCollection("cancelled");
    await makePayment(collection._id, "paid");

    assert.equal(await syncCollectionCompletion(collection._id), "unchanged");
    assert.equal(await statusOf(collection._id), "cancelled");
  });

  test("reconcile fixes collections that were settled before completion was derived", async () => {
    const stale = await makeCollection();
    await makePayment(stale._id, "paid");
    const open = await makeCollection();
    await makePayment(open._id, "unpaid");
    const cancelled = await makeCollection("cancelled");
    await makePayment(cancelled._id, "paid");

    const result = await reconcileCollectionStatuses();

    assert.equal(result.completed, 1);
    assert.equal(result.reopened, 0);
    assert.equal(await statusOf(stale._id), "completed");
    assert.equal(await statusOf(open._id), "active");
    assert.equal(await statusOf(cancelled._id), "cancelled");
  });

  test("failed completion audit is recovered once with its original actor and counts", async (t) => {
    const collection = await makeCollection();
    await makePayment(collection._id, "paid");
    const actor = { userId: new mongoose.Types.ObjectId().toString(), email: "original@ubu.ac.th" };
    const fault = t.mock.method(AuditLogModel, "updateOne", () => { throw new Error("injected audit outage"); });
    await assert.rejects(syncCollectionCompletion(collection._id, actor), /injected audit outage/);
    assert.equal(await statusOf(collection._id), "completed");
    assert.ok((await CollectionModel.findById(collection._id).lean())?.pendingCompletionAudit);
    fault.mock.restore();
    await Promise.all(Array.from({ length: 5 }, () => syncCollectionCompletion(collection._id)));
    const audits = await AuditLogModel.find({ entityId: collection._id, action: "completed" }).lean();
    assert.equal(audits.length, 1);
    assert.equal(String(audits[0].actorUserId), actor.userId);
    assert.equal(audits[0].actorEmail, actor.email);
    assert.deepEqual(audits[0].metadata, { totalPayments: 1, outstandingPayments: 0 });
    assert.equal((await CollectionModel.findById(collection._id).lean())?.pendingCompletionAudit, null);
  });

  test("an interrupted clear does not duplicate an already persisted transition audit", async (t) => {
    const collection = await makeCollection();
    await makePayment(collection._id, "paid");
    const fault = t.mock.method(CollectionModel, "updateOne", () => { throw new Error("injected clear outage"); });
    await assert.rejects(syncCollectionCompletion(collection._id), /injected clear outage/);
    assert.equal(await AuditLogModel.countDocuments({ entityId: collection._id, action: "completed" }), 1);
    fault.mock.restore();
    await Promise.all(Array.from({ length: 5 }, () => recoverPendingCollectionCompletion(collection._id)));
    assert.equal(await AuditLogModel.countDocuments({ entityId: collection._id, action: "completed" }), 1);
    assert.equal((await CollectionModel.findById(collection._id).lean())?.pendingCompletionAudit, null);
  });

  test("a later reopening preserves the earlier completion audit and its own distinct intent", async (t) => {
    const collection = await makeCollection();
    const payment = await makePayment(collection._id, "paid");
    const completeActor = { userId: new mongoose.Types.ObjectId().toString(), email: "complete@ubu.ac.th" };
    const reopenActor = { userId: new mongoose.Types.ObjectId().toString(), email: "reopen@ubu.ac.th" };
    const fault = t.mock.method(AuditLogModel, "updateOne", () => { throw new Error("injected audit outage"); });
    await assert.rejects(syncCollectionCompletion(collection._id, completeActor), /injected audit outage/);
    fault.mock.restore();
    await PaymentModel.updateOne({ _id: payment._id }, { $set: { status: "rejected" } });
    assert.equal(await syncCollectionCompletion(collection._id, reopenActor), "reopened");
    const audits = await AuditLogModel.find({ entityId: collection._id }).lean();
    assert.equal(audits.length, 2);
    const completed = audits.find((row) => row.action === "completed")!;
    const reopened = audits.find((row) => row.action === "reopened")!;
    assert.equal(String(completed.actorUserId), completeActor.userId);
    assert.equal(String(reopened.actorUserId), reopenActor.userId);
    assert.notEqual(String(completed._id), String(reopened._id));
    assert.deepEqual(completed.metadata, { totalPayments: 1, outstandingPayments: 0 });
    assert.deepEqual(reopened.metadata, { totalPayments: 1, outstandingPayments: 1 });
  });

  test("reconcile recovers audit-only pending work even when status is already correct", async (t) => {
    const collection = await makeCollection();
    await makePayment(collection._id, "paid");
    const fault = t.mock.method(AuditLogModel, "updateOne", () => { throw new Error("injected audit outage"); });
    await assert.rejects(syncCollectionCompletion(collection._id), /injected audit outage/);
    fault.mock.restore();
    const skipped = await recoverPendingCollectionCompletions({ expired: () => true, remainingMs: () => 0 });
    assert.equal(skipped.attempted, 0);
    const result = await reconcileCollectionStatuses();
    assert.equal(result.drifted, 0);
    assert.equal(result.recoveredAudits.recovered, 1);
    assert.equal(await AuditLogModel.countDocuments({ entityId: collection._id }), 1);
  });

  test("scheduled recovery retains one failed audit while continuing other collections", async (t) => {
    const collections = [await makeCollection(), await makeCollection()];
    for (const collection of collections) await makePayment(collection._id, "paid");
    const failAll = t.mock.method(AuditLogModel, "updateOne", () => { throw new Error("injected audit outage"); });
    for (const collection of collections) await assert.rejects(syncCollectionCompletion(collection._id), /injected audit outage/);
    failAll.mock.restore();
    const blocked = (await CollectionModel.findById(collections[0]._id).lean())!.pendingCompletionAudit!.operationId;
    const original = AuditLogModel.updateOne.bind(AuditLogModel);
    const failOne = t.mock.method(AuditLogModel, "updateOne", (...args: Parameters<typeof AuditLogModel.updateOne>) => {
      if (String((args[0] as unknown as Record<string, unknown>)._id) === String(blocked)) throw new Error("injected one-record outage");
      return original(...args);
    });
    const result = await recoverPendingCollectionCompletions();
    assert.equal(result.attempted, 2);
    assert.equal(result.recovered, 1);
    assert.equal(result.failed, 1);
    assert.ok((await CollectionModel.findById(collections[0]._id).lean())?.pendingCompletionAudit);
    failOne.mock.restore();
    await recoverPendingCollectionCompletions();
    assert.equal(await AuditLogModel.countDocuments({ entityType: "Collection" }), 2);
  });

  test("reconcile makes no writes for 200 consistent collections", async () => {
    const collectionIds = await CollectionModel.insertMany(
      Array.from({ length: 200 }, (_, index) => ({
        groupId: TEST_GROUP_ID,
        type: "urgent",
        title: `สม่ำเสมอ ${index}`,
        reason: null,
        amountPerMemberSatang: 10000,
        dueDate: new Date("2026-12-31T00:00:00.000Z"),
        status: "active",
        memberSnapshot: [],
      }))
    );
    await PaymentModel.insertMany(
      collectionIds.map((collection) => ({
        groupId: TEST_GROUP_ID,
        collectionId: collection._id,
        userId: new mongoose.Types.ObjectId(),
        studentRecordId: new mongoose.Types.ObjectId(),
        originalAmountSatang: 10000,
        balanceAppliedSatang: 0,
        netAmountDueSatang: 10000,
        status: "unpaid",
      }))
    );

    const result = await reconcileCollectionStatuses();
    assert.deepEqual(
      { completed: result.completed, reopened: result.reopened, drifted: result.drifted },
      { completed: 0, reopened: 0, drifted: 0 }
    );
    assert.equal(
      await AuditLogModel.countDocuments({ entityType: "Collection" }),
      0
    );
  });

  test("reconcile repairs only the requested number of drifted collections", async () => {
    const collections = [];
    for (let index = 0; index < 5; index++) {
      const collection = await makeCollection();
      await makePayment(collection._id, "paid");
      collections.push(collection);
    }

    const result = await reconcileCollectionStatuses({ limit: 2 });
    assert.equal(result.drifted, 5);
    assert.equal(result.completed, 2);
    assert.equal(
      await CollectionModel.countDocuments({ status: "completed" }),
      2
    );
    assert.equal(
      await AuditLogModel.countDocuments({
        entityType: "Collection",
        action: "completed",
      }),
      2
    );
  });
});
