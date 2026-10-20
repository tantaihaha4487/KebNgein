import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { connectTestDb, disconnectTestDb, clearCollections, TEST_GROUP_ID } from "../setup/test-db";
import { MemberBalanceLedgerModel, UserModel } from "@/lib/db/models";
import { tryWriteLedgerEntry, writeLedgerEntry, recomputeUserBalance } from "@/lib/balance/ledger";

const studentRecordId = new mongoose.Types.ObjectId();

/**
 * Opens the account through the ledger rather than setting `balanceSatang` directly, so the
 * cache-equals-ledger-sum invariant these tests assert is true at the start. Writing the field
 * straight onto the user would make every later assertion off by the opening amount.
 */
async function seedUser(balanceSatang: number) {
  const id = new mongoose.Types.ObjectId();
  const user = await UserModel.create({
    googleId: `google-${id}`,
    email: `ledger-${id}@ubu.ac.th`,
    name: "ผู้ใช้ทดสอบ",
    groupId: TEST_GROUP_ID,
    status: "active",
    studentRecordId,
    balanceSatang: 0,
    pdpaConsentAt: new Date(),
  });
  if (balanceSatang !== 0) {
    await writeLedgerEntry({
      userId: user._id,
      studentRecordId,
      sourceType: "admin_adjustment",
      amountDeltaSatang: balanceSatang,
      reason: "ยอดตั้งต้นสำหรับการทดสอบ",
    });
  }
  return user;
}

/** The ledger is the source of truth; User.balanceSatang is only a cache of its sum. */
async function ledgerTotal(userId: mongoose.Types.ObjectId): Promise<number> {
  const rows = await MemberBalanceLedgerModel.find({ userId }, { amountDeltaSatang: 1 }).lean();
  return rows.reduce((sum, r) => sum + r.amountDeltaSatang, 0);
}

describe("tryWriteLedgerEntry — conditional balance guard", () => {
  before(connectTestDb);
  after(disconnectTestDb);
  beforeEach(() => clearCollections("users", "memberbalanceledgers"));

  /*
    The double-spend regression. Before the conditional $inc, a member with 100 THB of credit could
    apply it to two different 100 THB payments: both requests read the same balance, and each
    payment's compare-and-swap guarded only its own row, so both matched. Two bills settled from
    one credit and a balance of -100.

    This test fails against an unconditional $inc — both calls return a number and the balance ends
    negative.
  */
  test("two concurrent spends of the same balance: exactly one succeeds", async () => {
    const user = await seedUser(10000);

    const results = await Promise.all([
      tryWriteLedgerEntry({
        userId: user._id,
        studentRecordId,
        sourceType: "credit_applied",
        amountDeltaSatang: -10000,
        requireBalanceAtLeastSatang: 10000,
      }),
      tryWriteLedgerEntry({
        userId: user._id,
        studentRecordId,
        sourceType: "credit_applied",
        amountDeltaSatang: -10000,
        requireBalanceAtLeastSatang: 10000,
      }),
    ]);

    const succeeded = results.filter((r) => r !== null);
    assert.equal(succeeded.length, 1, "exactly one spend may succeed");
    assert.equal(succeeded[0], 0);

    const fresh = await UserModel.findById(user._id).lean();
    assert.equal(fresh?.balanceSatang, 0, "balance must never go negative");
    assert.equal(await ledgerTotal(user._id), 0, "cache and ledger agree");
    // The opening entry plus exactly one spend — not two.
    assert.equal(await MemberBalanceLedgerModel.countDocuments({ userId: user._id }), 2);
  });

  test("five concurrent spends against a balance covering two: exactly two succeed", async () => {
    const user = await seedUser(20000);

    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        tryWriteLedgerEntry({
          userId: user._id,
          studentRecordId,
          sourceType: "credit_applied",
          amountDeltaSatang: -10000,
          requireBalanceAtLeastSatang: 10000,
        })
      )
    );

    assert.equal(results.filter((r) => r !== null).length, 2);
    const fresh = await UserModel.findById(user._id).lean();
    assert.equal(fresh?.balanceSatang, 0);
    assert.equal(await ledgerTotal(user._id), 0);
  });

  test("returns null and writes nothing when the balance is short", async () => {
    const user = await seedUser(5000);

    const result = await tryWriteLedgerEntry({
      userId: user._id,
      studentRecordId,
      sourceType: "credit_applied",
      amountDeltaSatang: -10000,
      requireBalanceAtLeastSatang: 10000,
    });

    assert.equal(result, null);
    const fresh = await UserModel.findById(user._id).lean();
    assert.equal(fresh?.balanceSatang, 5000, "a rejected spend must not move the balance");
    // Only the opening entry — the rejected spend wrote nothing.
    assert.equal(await MemberBalanceLedgerModel.countDocuments({ userId: user._id }), 1);
  });

  test("the compensating credit restores a reserved amount exactly", async () => {
    const user = await seedUser(10000);
    await tryWriteLedgerEntry({
      userId: user._id,
      studentRecordId,
      sourceType: "credit_applied",
      amountDeltaSatang: -10000,
      requireBalanceAtLeastSatang: 10000,
    });
    // What the route does when the payment CAS loses after the credit was already reserved.
    await writeLedgerEntry({
      userId: user._id,
      studentRecordId,
      sourceType: "credit_applied",
      amountDeltaSatang: 10000,
      reason: "คืนเครดิต: รายการถูกอัปเดตก่อนหน้า",
    });

    const fresh = await UserModel.findById(user._id).lean();
    assert.equal(fresh?.balanceSatang, 10000);
    assert.equal(await ledgerTotal(user._id), 10000, "cache and ledger agree after compensation");
  });
});

describe("writeLedgerEntry / recomputeUserBalance", () => {
  before(connectTestDb);
  after(disconnectTestDb);
  beforeEach(() => clearCollections("users", "memberbalanceledgers"));

  // The reason the cache update is an atomic $inc rather than read-then-save: concurrent deltas
  // for one user must all land, not clobber each other.
  test("concurrent unconditional deltas all land", async () => {
    const user = await seedUser(0);

    await Promise.all(
      Array.from({ length: 10 }, () =>
        writeLedgerEntry({
          userId: user._id,
          studentRecordId,
          sourceType: "admin_adjustment",
          amountDeltaSatang: 100,
        })
      )
    );

    const fresh = await UserModel.findById(user._id).lean();
    assert.equal(fresh?.balanceSatang, 1000, "no delta may be lost");
    assert.equal(await ledgerTotal(user._id), 1000);
  });

  test("recomputeUserBalance repairs a drifted cache from the ledger", async () => {
    const user = await seedUser(0);
    await writeLedgerEntry({
      userId: user._id,
      studentRecordId,
      sourceType: "admin_adjustment",
      amountDeltaSatang: 50000,
    });
    // Simulate a crash between the cache $inc and the ledger insert having left the cache wrong.
    await UserModel.findByIdAndUpdate(user._id, { $set: { balanceSatang: 99900 } });

    assert.equal(await recomputeUserBalance(user._id), 50000);
    const fresh = await UserModel.findById(user._id).lean();
    assert.equal(fresh?.balanceSatang, 50000);
  });
});
