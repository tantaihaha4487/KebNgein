import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { CollectionModel, MemberBalanceLedgerModel, NotificationJobModel, PaymentModel, UserModel } from "@/lib/db/models";
import { tryWriteLedgerEntry, writeLedgerEntry } from "@/lib/balance/ledger";
import { ensurePaymentsForCollection } from "@/lib/billing/create-collection";
import { clearCollections, connectTestDb, disconnectTestDb, TEST_GROUP_ID } from "../setup/test-db";

describe("collection balance reservation and recovery", () => {
  before(connectTestDb);
  after(disconnectTestDb);
  beforeEach(() => clearCollections("users", "payments", "collections", "memberbalanceledgers", "notificationjobs", "appsettings", "auditlogs"));
  async function fixture(balanceSatang: number) {
    const id = new mongoose.Types.ObjectId();
    const studentRecordId = new mongoose.Types.ObjectId();
    const user = await UserModel.create({ groupId: TEST_GROUP_ID, googleId: `collection-${id}`, email: `collection-${id}@ubu.ac.th`, name: "fixture", status: "active", studentRecordId });
    if (balanceSatang) await writeLedgerEntry({ userId: user._id, studentRecordId, sourceType: "admin_adjustment", amountDeltaSatang: balanceSatang });
    async function collection() {
      return CollectionModel.create({ groupId: TEST_GROUP_ID, type: "urgent", title: "fixture", amountPerMemberSatang: 10000, dueDate: new Date("2026-12-31"), memberSnapshot: [{ userId: user._id, studentRecordId, studentId: "65000000001", name: "fixture" }] });
    }
    await PaymentModel.init();
    await NotificationJobModel.init();
    return { user, studentRecordId, collection };
  }

  test("overlapping collections cannot spend the same opening credit", async () => {
    const f = await fixture(10000);
    const collections = await Promise.all([f.collection(), f.collection()]);
    await Promise.all(collections.map((collection) => ensurePaymentsForCollection(collection)));
    const payments = await PaymentModel.find({ userId: f.user._id }).lean();
    assert.equal(payments.reduce((sum, payment) => sum + payment.balanceAppliedSatang, 0), 10000);
    assert.equal(payments.filter((payment) => payment.status === "paid_by_credit").length, 1);
    assert.equal((await UserModel.findById(f.user._id).lean())?.balanceSatang, 0);
    assert.equal(await MemberBalanceLedgerModel.countDocuments({ sourceType: "credit_applied" }), 1);
  });

  test("overlapping debt carry-in is transferred into only one bill", async () => {
    const f = await fixture(-5000);
    const collections = await Promise.all([f.collection(), f.collection()]);
    await Promise.all(collections.map((collection) => ensurePaymentsForCollection(collection)));
    const payments = await PaymentModel.find({ userId: f.user._id }).lean();
    assert.equal(payments.reduce((sum, payment) => sum + payment.netAmountDueSatang, 0), 25000);
    assert.equal((await UserModel.findById(f.user._id).lean())?.balanceSatang, 0);
  });

  test("concurrent collection retries initialize one payment and one notice", async () => {
    const f = await fixture(5000);
    const collection = await f.collection();
    await Promise.all(Array.from({ length: 6 }, () => ensurePaymentsForCollection(collection)));
    const payment = await PaymentModel.findOne({ collectionId: collection._id }).lean();
    assert.equal(await PaymentModel.countDocuments({ collectionId: collection._id }), 1);
    assert.equal(payment?.netAmountDueSatang, 5000);
    assert.equal(payment?.balanceAppliedSatang, 5000);
    assert.equal(await MemberBalanceLedgerModel.countDocuments({ sourceType: "credit_applied" }), 1);
    assert.equal(await NotificationJobModel.countDocuments({ collectionId: collection._id }), 1);
  });

  test("payment-finalization failure is resumed without a second balance delta", async (t) => {
    const f = await fixture(10000);
    const collection = await f.collection();
    const fault = t.mock.method(PaymentModel, "updateOne", () => { throw new Error("injected payment outage"); });
    await assert.rejects(ensurePaymentsForCollection(collection), /injected payment outage/);
    assert.equal((await UserModel.findById(f.user._id).lean())?.balanceSatang, 0);
    assert.equal((await PaymentModel.findOne({ collectionId: collection._id }).lean())?.balanceInitializationPending, true);
    fault.mock.restore();
    await ensurePaymentsForCollection(collection);
    const payment = await PaymentModel.findOne({ collectionId: collection._id }).lean();
    assert.equal(payment?.status, "paid_by_credit");
    assert.equal(payment?.balanceInitializationPending, false);
    assert.equal(await MemberBalanceLedgerModel.countDocuments({ sourceType: "credit_applied" }), 1);
    assert.equal((await UserModel.findById(f.user._id).lean())?.pendingBalanceEntry, null);
  });

  test("zero balance produces no financial row and repairs a missed notice on retry", async (t) => {
    const f = await fixture(0);
    const collection = await f.collection();
    const fault = t.mock.method(NotificationJobModel, "create", () => { throw new Error("injected queue outage"); });
    await assert.rejects(ensurePaymentsForCollection(collection), /injected queue outage/);
    fault.mock.restore();
    await ensurePaymentsForCollection(collection);
    assert.equal(await NotificationJobModel.countDocuments({ collectionId: collection._id }), 1);
    assert.equal(await MemberBalanceLedgerModel.countDocuments({ userId: f.user._id }), 0);
  });

  test("collection creation and member spending share the same balance guard", async () => {
    const f = await fixture(10000);
    const collection = await f.collection();
    const [, spent] = await Promise.all([
      ensurePaymentsForCollection(collection),
      tryWriteLedgerEntry({ userId: f.user._id, studentRecordId: f.studentRecordId, sourceType: "credit_applied", amountDeltaSatang: -10000, requireBalanceAtLeastSatang: 10000 }),
    ]);
    const payment = await PaymentModel.findOne({ collectionId: collection._id }).lean();
    assert.equal((payment?.balanceAppliedSatang ?? 0) + (spent === null ? 0 : 10000), 10000);
    assert.equal((await UserModel.findById(f.user._id).lean())?.balanceSatang, 0);
  });
});
