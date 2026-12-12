import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import { cancelCollection, CollectionOperationError, editCollection, getCancellationPreview, getCollectionEditPreview } from "@/lib/billing/edit-cancel-collection";
import { acquireCollectionMutationLock, releaseCollectionMutationLock } from "@/lib/billing/collection-mutation-lock";
import { CollectionModel, MemberBalanceLedgerModel, PaymentModel, UserModel, AuditLogModel } from "@/lib/db/models";
import { clearCollections, connectTestDb, disconnectTestDb, TEST_GROUP_ID } from "../setup/test-db";
import type { PaymentStatus } from "@/lib/constants";

type FixturePayment = {
  label: string;
  status: PaymentStatus;
  balanceAppliedSatang: number;
  paidAmountSatang?: number;
};

async function makeFixture(specs: FixturePayment[], options: { collectionStatus?: "active" | "completed"; batchId?: mongoose.Types.ObjectId } = {}) {
  const members = await Promise.all(specs.map(async (spec) => {
    const studentRecordId = new mongoose.Types.ObjectId();
    const user = await UserModel.create({
      googleId: `collection-operation-${randomUUID()}`,
      email: `collection-operation-${randomUUID()}@ubu.ac.th`,
      name: spec.label,
      groupId: TEST_GROUP_ID,
      status: "active",
      studentRecordId,
      balanceSatang: 0,
    });
    return {
      spec,
      user,
      member: {
        userId: user._id,
        studentRecordId,
        studentId: `650000000${String(membersIndex(specs, spec)).padStart(2, "0")}`,
        name: spec.label,
      },
    };
  }));
  const collection = await CollectionModel.create({
    groupId: TEST_GROUP_ID,
    type: "urgent",
    title: "รายการทดสอบ",
    reason: "เหตุผลเดิม",
    amountPerMemberSatang: 10000,
    dueDate: new Date("2026-12-31T00:00:00.000Z"),
    status: options.collectionStatus ?? "active",
    batchId: options.batchId ?? null,
    memberSnapshot: members.map((entry) => entry.member),
  });
  // Sequential, so createdAt order matches spec order for the assertions below.
  const payments = [];
  for (const { spec, user, member } of members) payments.push(await PaymentModel.create({
    groupId: TEST_GROUP_ID,
    collectionId: collection._id,
    userId: user._id,
    studentRecordId: member.studentRecordId,
    originalAmountSatang: 10000,
    balanceAppliedSatang: spec.balanceAppliedSatang,
    netAmountDueSatang: Math.max(0, 10000 - spec.balanceAppliedSatang),
    paidAmountSatang: spec.paidAmountSatang ?? 0,
    status: spec.status,
  }));
  const actor = members[0]?.user ?? await UserModel.create({
    googleId: `collection-operation-admin-${randomUUID()}`,
    email: `collection-operation-admin-${randomUUID()}@ubu.ac.th`,
    name: "Test admin",
    groupId: TEST_GROUP_ID,
    status: "active",
  });
  return { collection, members, payments, actor };
}

function membersIndex(specs: FixturePayment[], spec: FixturePayment): number {
  return specs.indexOf(spec) + 1;
}

function actorFor(actor: { _id: mongoose.Types.ObjectId; email: string }) {
  return { userId: String(actor._id), email: actor.email };
}

describe("collection edit and cancellation", () => {
  before(connectTestDb);
  after(disconnectTestDb);
  beforeEach(() => clearCollections("collections", "payments", "users", "memberbalanceledgers", "auditlogs"));

  test("amount edit changes only unpaid snapshots and writes the before/after audit", async () => {
    const fixture = await makeFixture([
      { label: "ยังไม่จ่าย", status: "unpaid", balanceAppliedSatang: 5000 },
      { label: "รอตรวจ", status: "pending_review", balanceAppliedSatang: 2000 },
      { label: "สลิปไม่ผ่าน", status: "rejected", balanceAppliedSatang: -3000 },
      { label: "จ่ายแล้ว", status: "paid", balanceAppliedSatang: 1000, paidAmountSatang: 9000 },
    ]);
    const input = {
      collectionId: String(fixture.collection._id),
      groupId: String(TEST_GROUP_ID),
      title: "รายการแก้ไข",
      reason: "ปรับยอด",
      dueDate: new Date("2027-01-15T00:00:00.000Z"),
      amountPerMemberSatang: 20000,
    };
    const preview = await getCollectionEditPreview(input);
    assert.equal(preview.affectedPaymentCount, 1);
    const initialBalances = await UserModel.find({ _id: { $in: fixture.members.map((entry) => entry.user._id) } }).select("balanceSatang").lean();

    const result = await editCollection({ ...input, actor: actorFor(fixture.actor), previewHash: preview.previewHash });
    assert.equal(result.affectedPaymentCount, 1);
    assert.equal(result.affectedMembers.length, 1);
    assert.equal(result.affectedMembers[0]?.name, "ยังไม่จ่าย");

    const payments = await PaymentModel.find({ collectionId: fixture.collection._id }).sort({ createdAt: 1 }).lean();
    assert.deepEqual(payments.map((payment) => payment.originalAmountSatang), [20000, 10000, 10000, 10000]);
    assert.deepEqual(payments.map((payment) => payment.netAmountDueSatang), [15000, 8000, 13000, 9000]);
    assert.deepEqual(payments.map((payment) => payment.status), ["unpaid", "pending_review", "rejected", "paid"]);
    const balancesAfter = await UserModel.find({ _id: { $in: fixture.members.map((entry) => entry.user._id) } }).select("balanceSatang").lean();
    assert.deepEqual(balancesAfter.map((user) => user.balanceSatang), initialBalances.map((user) => user.balanceSatang));

    const audit = await AuditLogModel.findOne({ groupId: TEST_GROUP_ID, entityId: String(fixture.collection._id), action: "edited" }).lean();
    assert.equal(audit?.metadata.affectedPaymentCount, 1);
    assert.equal((audit?.metadata.before as Record<string, unknown>)?.title, "รายการทดสอบ");
    assert.equal((audit?.metadata.after as Record<string, unknown>)?.title, "รายการแก้ไข");
  });

  test("completed collections reject edits with 409", async () => {
    const fixture = await makeFixture([], { collectionStatus: "completed" });
    await assert.rejects(
      editCollection({
        collectionId: String(fixture.collection._id),
        groupId: String(TEST_GROUP_ID),
        actor: actorFor(fixture.actor),
        title: "แก้ไม่ได้",
        reason: null,
        dueDate: new Date("2027-01-01T00:00:00.000Z"),
        amountPerMemberSatang: 10000,
        previewHash: "0".repeat(64),
      }),
      (error: unknown) => error instanceof CollectionOperationError && error.status === 409
    );
  });

  test("editing below already-consumed credit clamps net to zero and keeps the payment unpaid", async () => {
    const fixture = await makeFixture([{ label: "เครดิตครอบคลุมยอดใหม่", status: "unpaid", balanceAppliedSatang: 8000 }]);
    const input = {
      collectionId: String(fixture.collection._id),
      groupId: String(TEST_GROUP_ID),
      title: "รายการยอดลดลง",
      reason: "ลดราคาตามจริง",
      dueDate: new Date("2027-01-15T00:00:00.000Z"),
      amountPerMemberSatang: 5000,
    };
    const preview = await getCollectionEditPreview(input);
    const balanceBefore = (await UserModel.findById(fixture.members[0]?.user._id).lean())?.balanceSatang;

    await editCollection({ ...input, actor: actorFor(fixture.actor), previewHash: preview.previewHash });

    const payment = await PaymentModel.findById(fixture.payments[0]?._id).lean();
    assert.equal(payment?.originalAmountSatang, 5000);
    assert.equal(payment?.balanceAppliedSatang, 8000);
    assert.equal(payment?.netAmountDueSatang, 0);
    assert.equal(payment?.status, "unpaid");
    assert.equal((await UserModel.findById(fixture.members[0]?.user._id).lean())?.balanceSatang, balanceBefore);
  });

  test("preview lists only eligible payments and cancel returns credit, restores debt, and leaves cash-paid rows alone", async () => {
    const fixture = await makeFixture([
      { label: "เครดิตที่คืน", status: "unpaid", balanceAppliedSatang: 3000 },
      { label: "หนี้ที่คืน", status: "rejected", balanceAppliedSatang: -2000 },
      { label: "รอตรวจ", status: "pending_review", balanceAppliedSatang: 1000 },
      { label: "จ่ายด้วยเครดิต", status: "paid_by_credit", balanceAppliedSatang: 5000 },
      { label: "เงินสด", status: "paid", balanceAppliedSatang: 7000, paidAmountSatang: 10000 },
    ]);
    const preview = await getCancellationPreview({ collectionId: String(fixture.collection._id), groupId: String(TEST_GROUP_ID) });
    assert.deepEqual(preview.members.map((member) => member.name), ["เครดิตที่คืน", "หนี้ที่คืน", "รอตรวจ", "จ่ายด้วยเครดิต"]);
    assert.deepEqual(preview.members.map((member) => [member.creditToReturnSatang, member.debtToRestoreSatang]), [[3000, 0], [0, 2000], [1000, 0], [5000, 0]]);
    assert.deepEqual(preview.totals, {
      reversalEligiblePaymentCount: 4,
      creditToReturnSatang: 9000,
      debtToRestoreSatang: 2000,
      cashPaidPaymentCount: 1,
    });

    const input = {
      collectionId: String(fixture.collection._id),
      groupId: String(TEST_GROUP_ID),
      actor: actorFor(fixture.actor),
      reason: "ยกเลิกกิจกรรม",
      previewHash: preview.previewHash,
    };
    const outcomes = await Promise.allSettled([cancelCollection(input), cancelCollection(input)]);
    assert.equal(outcomes.filter((outcome) => outcome.status === "fulfilled").length, 1);
    assert.equal((await CollectionModel.findById(fixture.collection._id).lean())?.status, "cancelled");

    const balances = new Map((await UserModel.find({ _id: { $in: fixture.members.map((entry) => entry.user._id) } }).lean())
      .map((user) => [String(user._id), user.balanceSatang]));
    assert.equal(balances.get(String(fixture.members[0]?.user._id)), 3000);
    assert.equal(balances.get(String(fixture.members[1]?.user._id)), -2000);
    assert.equal(balances.get(String(fixture.members[2]?.user._id)), 1000);
    assert.equal(balances.get(String(fixture.members[3]?.user._id)), 5000);
    assert.equal(balances.get(String(fixture.members[4]?.user._id)), 0);

    const payments = await PaymentModel.find({ collectionId: fixture.collection._id }).sort({ createdAt: 1 }).lean();
    assert.deepEqual(payments.map((payment) => payment.status), ["unpaid", "rejected", "pending_review", "paid_by_credit", "paid"]);
    assert.ok(payments.slice(0, 4).every((payment) => payment.cancellationReversedAt));
    assert.equal(payments[4]?.cancellationReversedAt, null);
    assert.equal(await MemberBalanceLedgerModel.countDocuments({ collectionId: fixture.collection._id, sourceType: "collection_cancelled" }), 4);
    const audit = await AuditLogModel.findOne({ groupId: TEST_GROUP_ID, entityId: String(fixture.collection._id), action: "cancelled" }).lean();
    assert.equal(audit?.metadata.creditReturnedSatang, 9000);
    assert.equal(audit?.metadata.debtRestoredSatang, 2000);
    assert.equal(audit?.metadata.cashPaidPaymentCount, 1);
  });

  test("a stale preview is rejected and a missing reason is required", async () => {
    const fixture = await makeFixture([{ label: "สมาชิก", status: "unpaid", balanceAppliedSatang: 0 }]);
    const preview = await getCancellationPreview({ collectionId: String(fixture.collection._id), groupId: String(TEST_GROUP_ID) });
    await PaymentModel.updateOne({ _id: fixture.payments[0]!._id }, { $set: { status: "rejected" }, $inc: { mutationRevision: 1 } });
    await assert.rejects(
      cancelCollection({ collectionId: String(fixture.collection._id), groupId: String(TEST_GROUP_ID), actor: actorFor(fixture.actor), reason: "cancel", previewHash: preview.previewHash }),
      (error: unknown) => error instanceof CollectionOperationError && error.status === 409
    );
    await assert.rejects(
      cancelCollection({ collectionId: String(fixture.collection._id), groupId: String(TEST_GROUP_ID), actor: actorFor(fixture.actor), reason: " ", previewHash: preview.previewHash }),
      (error: unknown) => error instanceof CollectionOperationError && error.status === 400
    );
    assert.equal((await CollectionModel.findById(fixture.collection._id).lean())?.status, "active");
  });

  test("retry recovers a crash after the ledger write without returning credit twice", async (t) => {
    const fixture = await makeFixture([{ label: "สมาชิก", status: "unpaid", balanceAppliedSatang: 3500 }]);
    const preview = await getCancellationPreview({ collectionId: String(fixture.collection._id), groupId: String(TEST_GROUP_ID) });
    const input = {
      collectionId: String(fixture.collection._id),
      groupId: String(TEST_GROUP_ID),
      actor: actorFor(fixture.actor),
      reason: "ทดสอบกู้คืน",
      previewHash: preview.previewHash,
    };
    const fault = t.mock.method(PaymentModel, "updateOne", () => { throw new Error("injected payment finalization failure"); });
    await assert.rejects(cancelCollection(input), /injected payment finalization failure/);
    fault.mock.restore();
    assert.equal((await UserModel.findById(fixture.members[0]?.user._id).lean())?.balanceSatang, 3500);

    await cancelCollection(input);
    assert.equal((await UserModel.findById(fixture.members[0]?.user._id).lean())?.balanceSatang, 3500);
    assert.equal(await MemberBalanceLedgerModel.countDocuments({ paymentId: fixture.payments[0]!._id, sourceType: "collection_cancelled" }), 1);
    const payment = await PaymentModel.findById(fixture.payments[0]!._id).lean();
    assert.equal(payment?.cancellationReversalPending, false);
    assert.ok(payment?.cancellationReversedAt);
  });

  test("payment mutation gate returns 409 after cancellation starts", async () => {
    const fixture = await makeFixture([{ label: "สมาชิก", status: "unpaid", balanceAppliedSatang: 0 }]);
    await CollectionModel.updateOne({ _id: fixture.collection._id }, { $set: { status: "cancelled" } });
    const result = await acquireCollectionMutationLock({ collectionId: fixture.collection._id, groupId: TEST_GROUP_ID, mode: "payment" });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.status, 409);
      assert.match(result.error, /ยกเลิกแล้ว/);
    }
  });

  test("payment actions share a collection but exclude edit and cancel until released", async () => {
    const fixture = await makeFixture([{ label: "สมาชิก", status: "unpaid", balanceAppliedSatang: 0 }]);
    const lockInput = { collectionId: fixture.collection._id, groupId: TEST_GROUP_ID };
    const first = await acquireCollectionMutationLock({ ...lockInput, mode: "payment" });
    const second = await acquireCollectionMutationLock({ ...lockInput, mode: "payment" });
    assert.equal(first.ok, true);
    assert.equal(second.ok, true);

    const blockedEdit = await acquireCollectionMutationLock({ ...lockInput, mode: "edit" });
    assert.equal(blockedEdit.ok, false);

    if (first.ok) await releaseCollectionMutationLock({ ...lockInput, token: first.token });
    assert.equal((await acquireCollectionMutationLock({ ...lockInput, mode: "cancel" })).ok, false);
    if (second.ok) await releaseCollectionMutationLock({ ...lockInput, token: second.token });

    const edit = await acquireCollectionMutationLock({ ...lockInput, mode: "edit" });
    assert.equal(edit.ok, true);
    const blockedPayment = await acquireCollectionMutationLock({ ...lockInput, mode: "payment" });
    assert.equal(blockedPayment.ok, false);
    if (edit.ok) await releaseCollectionMutationLock({ ...lockInput, token: edit.token });
    assert.equal((await acquireCollectionMutationLock({ ...lockInput, mode: "payment" })).ok, true);
  });

  test("an expired payment lease does not block cancellation", async () => {
    const fixture = await makeFixture([{ label: "สมาชิก", status: "unpaid", balanceAppliedSatang: 0 }]);
    await CollectionModel.updateOne(
      { _id: fixture.collection._id },
      { $push: { paymentLeases: { token: new mongoose.Types.ObjectId(), leaseExpiresAt: new Date(Date.now() - 1000) } } }
    );
    const cancel = await acquireCollectionMutationLock({ collectionId: fixture.collection._id, groupId: TEST_GROUP_ID, mode: "cancel" });
    assert.equal(cancel.ok, true);
  });
});
