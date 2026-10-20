import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { AuditLogModel, CollectionModel, MemberBalanceLedgerModel, PaymentModel, UserModel } from "@/lib/db/models";
import { recoverPendingBalanceEntries, recoverPendingBalanceEntry, writeLedgerEntry } from "@/lib/balance/ledger";
import { applyMemberCredit } from "@/lib/billing/apply-member-credit";
import { clearCollections, connectTestDb, disconnectTestDb, TEST_GROUP_ID } from "../setup/test-db";

describe("member credit recovery", () => {
  before(connectTestDb);
  after(disconnectTestDb);
  beforeEach(() => clearCollections("users", "payments", "collections", "memberbalanceledgers", "auditlogs"));
  async function fixture(balanceSatang = 10000) {
    const id = new mongoose.Types.ObjectId();
    const studentRecordId = new mongoose.Types.ObjectId();
    const user = await UserModel.create({ groupId: TEST_GROUP_ID, googleId: `credit-${id}`, email: `credit-${id}@ubu.ac.th`, name: "fixture", status: "active", studentRecordId });
    const collection = await CollectionModel.create({ groupId: TEST_GROUP_ID, type: "urgent", title: "fixture", amountPerMemberSatang: 10000, dueDate: new Date("2026-12-31"), memberSnapshot: [] });
    const payment = await PaymentModel.create({ groupId: TEST_GROUP_ID, collectionId: collection._id, userId: user._id, studentRecordId, originalAmountSatang: 10000, netAmountDueSatang: 10000 });
    await writeLedgerEntry({ userId: user._id, studentRecordId, sourceType: "admin_adjustment", amountDeltaSatang: balanceSatang });
    return { user, payment, collection, studentRecordId };
  }

  test("failure before payment update retains enough intent to finish exactly once", async (t) => {
    const f = await fixture();
    const fault = t.mock.method(PaymentModel, "findOneAndUpdate", () => { throw new Error("injected payment outage"); });
    await assert.rejects(applyMemberCredit(String(f.user._id), String(f.payment._id)), /injected payment outage/);
    assert.equal((await UserModel.findById(f.user._id).lean())?.balanceSatang, 0);
    assert.equal((await PaymentModel.findById(f.payment._id).lean())?.netAmountDueSatang, 10000);
    fault.mock.restore();
    await Promise.all(Array.from({ length: 5 }, () => recoverPendingBalanceEntry(f.user._id)));
    assert.equal((await PaymentModel.findById(f.payment._id).lean())?.status, "paid_by_credit");
    assert.equal(await MemberBalanceLedgerModel.countDocuments({ sourceType: "credit_applied" }), 1);
    assert.equal(await AuditLogModel.countDocuments({ action: "credit_applied" }), 1);
    assert.equal((await UserModel.findById(f.user._id).lean())?.pendingBalanceEntry, null);
  });

  test("failure after payment update resumes ledger and audit without another discount", async (t) => {
    const f = await fixture();
    const fault = t.mock.method(MemberBalanceLedgerModel, "updateOne", () => { throw new Error("injected ledger outage"); });
    await assert.rejects(applyMemberCredit(String(f.user._id), String(f.payment._id)), /injected ledger outage/);
    assert.equal((await PaymentModel.findById(f.payment._id).lean())?.netAmountDueSatang, 0);
    fault.mock.restore();
    await Promise.all(Array.from({ length: 5 }, () => recoverPendingBalanceEntry(f.user._id)));
    assert.equal((await PaymentModel.findById(f.payment._id).lean())?.balanceAppliedSatang, 10000);
    assert.equal((await UserModel.findById(f.user._id).lean())?.balanceSatang, 0);
    assert.equal(await MemberBalanceLedgerModel.countDocuments({ sourceType: "credit_applied" }), 1);
    assert.equal(await AuditLogModel.countDocuments({ action: "credit_applied" }), 1);
  });

  test("audit failure is recovered once after money is committed", async (t) => {
    const f = await fixture();
    const fault = t.mock.method(AuditLogModel, "updateOne", () => { throw new Error("injected audit outage"); });
    await assert.rejects(applyMemberCredit(String(f.user._id), String(f.payment._id)), /injected audit outage/);
    fault.mock.restore();
    await Promise.all(Array.from({ length: 5 }, () => recoverPendingBalanceEntry(f.user._id)));
    assert.equal(await AuditLogModel.countDocuments({ action: "credit_applied" }), 1);
    assert.equal(await MemberBalanceLedgerModel.countDocuments({ sourceType: "credit_applied" }), 1);
  });

  test("a changed payment causes the reserve to be returned without a debit row", async (t) => {
    const f = await fixture();
    const original = PaymentModel.findOneAndUpdate.bind(PaymentModel);
    let injected = false;
    t.mock.method(PaymentModel, "findOneAndUpdate", (...args: Parameters<typeof original>) => {
      const query = original(...args);
      const execute = query.exec.bind(query);
      query.exec = async () => {
        if (!injected) {
          injected = true;
          await PaymentModel.updateOne({ _id: f.payment._id }, { $set: { status: "pending_review" }, $inc: { mutationRevision: 1 } });
        }
        return execute();
      };
      return query;
    });
    const result = await applyMemberCredit(String(f.user._id), String(f.payment._id));
    assert.equal(result.ok, false);
    assert.equal((await UserModel.findById(f.user._id).lean())?.balanceSatang, 10000);
    assert.equal(await MemberBalanceLedgerModel.countDocuments({ sourceType: "credit_applied" }), 0);
  });

  test("an interrupted refund is retried without giving a changed payment a discount", async (t) => {
    const f = await fixture();
    const original = PaymentModel.findOneAndUpdate.bind(PaymentModel);
    let injected = false;
    const paymentRace = t.mock.method(PaymentModel, "findOneAndUpdate", (...args: Parameters<typeof original>) => {
      const query = original(...args);
      const execute = query.exec.bind(query);
      query.exec = async () => {
        if (!injected) {
          injected = true;
          await PaymentModel.updateOne({ _id: f.payment._id }, { $set: { status: "pending_review" }, $inc: { mutationRevision: 1 } });
        }
        return execute();
      };
      return query;
    });
    const refundOutage = t.mock.method(UserModel, "updateOne", () => { throw new Error("injected refund outage"); });
    await assert.rejects(applyMemberCredit(String(f.user._id), String(f.payment._id)), /injected refund outage/);
    assert.equal((await UserModel.findById(f.user._id).lean())?.balanceSatang, 0);
    refundOutage.mock.restore();
    paymentRace.mock.restore();
    await Promise.all(Array.from({ length: 5 }, () => recoverPendingBalanceEntry(f.user._id)));
    assert.equal((await UserModel.findById(f.user._id).lean())?.balanceSatang, 10000);
    assert.equal((await PaymentModel.findById(f.payment._id).lean())?.netAmountDueSatang, 10000);
    assert.equal(await MemberBalanceLedgerModel.countDocuments({ sourceType: "credit_applied" }), 0);
    assert.equal(await AuditLogModel.countDocuments({ action: "credit_applied" }), 0);
  });

  test("a delayed recovery cannot discount after rollback and a payment status round trip", async (t) => {
    const f = await fixture();
    const outage = t.mock.method(PaymentModel, "findOneAndUpdate", () => { throw new Error("pause reserve"); });
    await assert.rejects(applyMemberCredit(String(f.user._id), String(f.payment._id)), /pause reserve/);
    outage.mock.restore();
    const original = PaymentModel.findOneAndUpdate.bind(PaymentModel);
    let release!: () => void;
    let entered!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const started = new Promise<void>((resolve) => { entered = resolve; });
    let calls = 0;
    t.mock.method(PaymentModel, "findOneAndUpdate", (...args: Parameters<typeof original>) => {
      const query = original(...args);
      const execute = query.exec.bind(query);
      query.exec = async () => {
        const call = ++calls;
        if (call === 1) { entered(); await gate; }
        if (call === 2) await PaymentModel.updateOne({ _id: f.payment._id }, { $set: { status: "pending_review" }, $inc: { mutationRevision: 1 } });
        return execute();
      };
      return query;
    });
    const delayed = recoverPendingBalanceEntry(f.user._id);
    await started;
    try {
      await recoverPendingBalanceEntry(f.user._id);
      await PaymentModel.updateOne({ _id: f.payment._id }, { $set: { status: "rejected" }, $inc: { mutationRevision: 1 } });
    } finally { release(); }
    await delayed;
    assert.equal((await UserModel.findById(f.user._id).lean())?.balanceSatang, 10000);
    assert.equal((await PaymentModel.findById(f.payment._id).lean())?.netAmountDueSatang, 10000);
    assert.equal(await MemberBalanceLedgerModel.countDocuments({ sourceType: "credit_applied" }), 0);
  });

  test("concurrent button submissions spend and audit once", async () => {
    const f = await fixture();
    const results = await Promise.all(Array.from({ length: 6 }, () => applyMemberCredit(String(f.user._id), String(f.payment._id))));
    assert.equal(results.filter((result) => result.ok).length, 1);
    assert.equal(await MemberBalanceLedgerModel.countDocuments({ sourceType: "credit_applied" }), 1);
    assert.equal(await AuditLogModel.countDocuments({ action: "credit_applied" }), 1);
  });

  test("revocation between the balance read and reservation prevents spending", async (t) => {
    const f = await fixture();
    const original = UserModel.findOneAndUpdate.bind(UserModel);
    let injected = false;
    t.mock.method(UserModel, "findOneAndUpdate", (...args: Parameters<typeof original>) => {
      const query = original(...args);
      const execute = query.exec.bind(query);
      query.exec = async () => {
        if (!injected) {
          injected = true;
          await UserModel.updateOne({ _id: f.user._id }, { $set: { status: "disabled" } });
        }
        return execute();
      };
      return query;
    });
    const result = await applyMemberCredit(String(f.user._id), String(f.payment._id));
    assert.equal(result.ok, false);
    assert.equal((await UserModel.findById(f.user._id).lean())?.balanceSatang, 10000);
    assert.equal(await MemberBalanceLedgerModel.countDocuments({ sourceType: "credit_applied" }), 0);
  });

  test("partial credits can be applied in separate legitimate operations", async () => {
    const f = await fixture(5000);
    const first = await applyMemberCredit(String(f.user._id), String(f.payment._id));
    assert.equal(first.ok, true);
    assert.equal((await PaymentModel.findById(f.payment._id).lean())?.netAmountDueSatang, 5000);
    await writeLedgerEntry({ userId: f.user._id, studentRecordId: f.studentRecordId, sourceType: "admin_adjustment", amountDeltaSatang: 5000 });
    const second = await applyMemberCredit(String(f.user._id), String(f.payment._id));
    assert.equal(second.ok, true);
    assert.equal((await PaymentModel.findById(f.payment._id).lean())?.status, "paid_by_credit");
    assert.equal(await MemberBalanceLedgerModel.countDocuments({ sourceType: "credit_applied" }), 2);
  });

  test("scheduled recovery finishes an abandoned intent after its owner becomes inactive", async (t) => {
    const f = await fixture();
    const fault = t.mock.method(PaymentModel, "findOneAndUpdate", () => { throw new Error("injected outage"); });
    await assert.rejects(applyMemberCredit(String(f.user._id), String(f.payment._id)), /injected outage/);
    fault.mock.restore();
    await UserModel.updateOne({ _id: f.user._id }, { $set: { status: "disabled" } });
    const result = await recoverPendingBalanceEntries();
    assert.equal(result.recovered, 1);
    assert.equal(result.failed, 0);
    assert.equal((await PaymentModel.findById(f.payment._id).lean())?.status, "paid_by_credit");
    assert.equal(await AuditLogModel.countDocuments({ action: "credit_applied" }), 1);
  });

  test("scheduled recovery respects an already exhausted budget", async (t) => {
    const f = await fixture();
    const fault = t.mock.method(PaymentModel, "findOneAndUpdate", () => { throw new Error("injected outage"); });
    await assert.rejects(applyMemberCredit(String(f.user._id), String(f.payment._id)), /injected outage/);
    fault.mock.restore();
    const result = await recoverPendingBalanceEntries({ expired: () => true, remainingMs: () => 0 });
    assert.equal(result.attempted, 0);
    assert.equal(result.skippedForBudget, true);
    assert.ok((await UserModel.findById(f.user._id).lean())?.pendingBalanceEntry);
  });

  test("another member cannot apply the owner's credit", async () => {
    const f = await fixture();
    const result = await applyMemberCredit(String(new mongoose.Types.ObjectId()), String(f.payment._id));
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.status, 404);
    assert.equal((await UserModel.findById(f.user._id).lean())?.balanceSatang, 10000);
  });
});
