import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MemberBalanceLedgerModel, UserModel } from "@/lib/db/models";
import { recoverPendingBalanceEntry, recomputeUserBalance, writeLedgerEntry } from "@/lib/balance/ledger";
import { clearCollections, connectTestDb, disconnectTestDb, TEST_GROUP_ID } from "../setup/test-db";

describe("recoverable balance journal", () => {
  before(connectTestDb);
  after(disconnectTestDb);
  beforeEach(() => clearCollections("users", "memberbalanceledgers"));
  async function fixture() {
    const id = new mongoose.Types.ObjectId();
    const user = await UserModel.create({ googleId: `journal-${id}`, email: `journal-${id}@ubu.ac.th`, name: "fixture", status: "active", groupId: TEST_GROUP_ID });
    return { userId: user._id, studentRecordId: new mongoose.Types.ObjectId(), sourceType: "admin_adjustment" as const, amountDeltaSatang: 1500, operationId: new mongoose.Types.ObjectId() };
  }

  test("a failed ledger insert retains the atomic delta and journal for retry", async (t) => {
    const input = await fixture();
    const fault = t.mock.method(MemberBalanceLedgerModel, "updateOne", () => { throw new Error("injected ledger outage"); });
    await assert.rejects(writeLedgerEntry(input), /injected ledger outage/);
    const interrupted = await UserModel.findById(input.userId).lean();
    assert.equal(interrupted?.balanceSatang, 1500);
    assert.equal(String(interrupted?.pendingBalanceEntry?.ledgerId), String(input.operationId));
    fault.mock.restore();
    assert.equal(await writeLedgerEntry(input), 1500);
    await recoverPendingBalanceEntry(input.userId);
    assert.equal(await MemberBalanceLedgerModel.countDocuments({ userId: input.userId }), 1);
    assert.equal((await UserModel.findById(input.userId).lean())?.pendingBalanceEntry, null);
  });

  test("a crash after ledger insertion does not debit again or insert twice", async (t) => {
    const input = await fixture();
    const fault = t.mock.method(UserModel, "updateOne", () => { throw new Error("injected journal-clear outage"); });
    await assert.rejects(writeLedgerEntry(input), /injected journal-clear outage/);
    assert.equal(await MemberBalanceLedgerModel.countDocuments({ userId: input.userId }), 1);
    fault.mock.restore();
    const results = await Promise.all(Array.from({ length: 6 }, () => writeLedgerEntry(input)));
    assert.deepEqual(results, Array(6).fill(1500));
    assert.equal((await UserModel.findById(input.userId).lean())?.balanceSatang, 1500);
    assert.equal(await MemberBalanceLedgerModel.countDocuments({ userId: input.userId }), 1);
  });

  test("stable operation ids reject a different amount", async () => {
    const input = await fixture();
    await writeLedgerEntry(input);
    await assert.rejects(writeLedgerEntry({ ...input, amountDeltaSatang: 100 }), /reused/);
    assert.equal((await UserModel.findById(input.userId).lean())?.balanceSatang, 1500);
  });

  test("repair retries when a delta arrives after the aggregate snapshot", async (t) => {
    const input = await fixture();
    await writeLedgerEntry(input);
    const original = MemberBalanceLedgerModel.aggregate.bind(MemberBalanceLedgerModel);
    let injected = false;
    t.mock.method(MemberBalanceLedgerModel, "aggregate", (...args: Parameters<typeof original>) => {
      const query = original(...args);
      const execute = query.exec.bind(query);
      query.exec = async () => {
        const rows = await execute();
        if (!injected) {
          injected = true;
          await writeLedgerEntry({ ...input, operationId: new mongoose.Types.ObjectId(), amountDeltaSatang: 100 });
        }
        return rows;
      };
      return query;
    });
    assert.equal(await recomputeUserBalance(input.userId), 1600);
    assert.equal((await UserModel.findById(input.userId).lean())?.balanceSatang, 1600);
  });

  test("repair and concurrent writes converge to the ledger total", async () => {
    const input = await fixture();
    await writeLedgerEntry(input);
    await UserModel.updateOne({ _id: input.userId }, { $set: { balanceSatang: 99999 } });
    await Promise.all([
      recomputeUserBalance(input.userId),
      ...Array.from({ length: 8 }, () => writeLedgerEntry({ ...input, operationId: new mongoose.Types.ObjectId(), amountDeltaSatang: 100 })),
    ]);
    assert.equal((await UserModel.findById(input.userId).lean())?.balanceSatang, 2300);
    assert.equal(await MemberBalanceLedgerModel.countDocuments({ userId: input.userId }), 9);
  });
});
