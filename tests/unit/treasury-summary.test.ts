import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { connectTestDb, disconnectTestDb, clearCollections, TEST_GROUP_ID } from "../setup/test-db";
import { getTreasurySummary } from "@/lib/treasury/summary";
import { createTreasuryEntry, voidTreasuryEntry } from "@/lib/treasury/entries";
import { CohortGroupModel, PaymentModel, TreasuryEntryModel } from "@/lib/db/models";
import type { PaymentStatus, TreasuryEntryType } from "@/lib/constants";

/**
 * The central fund's income is DERIVED from payments at read time rather than stored as a treasury
 * row per approval. These tests pin that down: the only way `collectedSatang` can be wrong is if
 * the aggregation's filter is wrong, and there is no second copy of the figure to drift from.
 */
describe("getTreasurySummary — the central fund balance", () => {
  before(async () => {
    await connectTestDb();
  });

  after(async () => {
    await disconnectTestDb();
  });

  beforeEach(async () => {
    await clearCollections("payments", "treasuryentries");
    await CohortGroupModel.updateOne({ _id: TEST_GROUP_ID }, { $set: { "settings.treasuryOpeningBalanceSatang": 0 } });
  });

  async function setOpeningBalance(satang: number) {
    await CohortGroupModel.updateOne(
      { _id: TEST_GROUP_ID },
      { $set: { "settings.treasuryOpeningBalanceSatang": satang } }
    );
  }

  /** Each payment gets a fresh user/collection pair — {collectionId, userId} is uniquely indexed. */
  async function makePayment(status: PaymentStatus, paidAmountSatang: number, netDue = 10000) {
    return PaymentModel.create({
      groupId: TEST_GROUP_ID,
      collectionId: new mongoose.Types.ObjectId(),
      userId: new mongoose.Types.ObjectId(),
      studentRecordId: new mongoose.Types.ObjectId(),
      originalAmountSatang: netDue,
      balanceAppliedSatang: 0,
      netAmountDueSatang: netDue,
      paidAmountSatang,
      status,
    });
  }

  async function makeEntry(entryType: TreasuryEntryType, amountSatang: number) {
    return createTreasuryEntry({
      groupId: TEST_GROUP_ID,
      entryType,
      title: entryType === "expense" ? "ค่าอุปกรณ์" : "เงินบริจาค",
      amountSatang,
      occurredOn: new Date("2026-07-01T00:00:00.000Z"),
      note: null,
      createdBy: new mongoose.Types.ObjectId(),
    });
  }

  test("an empty fund is zero everywhere", async () => {
    const summary = await getTreasurySummary(String(TEST_GROUP_ID));
    assert.deepEqual(summary, {
      openingBalanceSatang: 0,
      collectedSatang: 0,
      manualIncomeSatang: 0,
      totalIncomeSatang: 0,
      totalExpenseSatang: 0,
      centralBalanceSatang: 0,
    });
  });

  test("opening + collected + manual income − expenses equals the central balance", async () => {
    await setOpeningBalance(50000);
    await makePayment("paid", 10000);
    await makePayment("paid", 25000);
    await makeEntry("income", 7000);
    await makeEntry("expense", 30000);

    const summary = await getTreasurySummary(String(TEST_GROUP_ID));
    assert.equal(summary.openingBalanceSatang, 50000);
    assert.equal(summary.collectedSatang, 35000);
    assert.equal(summary.manualIncomeSatang, 7000);
    assert.equal(summary.totalIncomeSatang, 92000);
    assert.equal(summary.totalExpenseSatang, 30000);
    assert.equal(summary.centralBalanceSatang, 62000);
    // The identity that must hold for every possible fund state.
    assert.equal(
      summary.centralBalanceSatang,
      summary.openingBalanceSatang +
        summary.collectedSatang +
        summary.manualIncomeSatang -
        summary.totalExpenseSatang
    );
  });

  test("a paid_by_credit payment contributes nothing — no new cash reached the fund", async () => {
    // The member settled with credit they had already transferred earlier. Counting it again would
    // inflate the fund by money that was banked once and spent twice.
    await makePayment("paid_by_credit", 0);
    const summary = await getTreasurySummary(String(TEST_GROUP_ID));
    assert.equal(summary.collectedSatang, 0);
    assert.equal(summary.centralBalanceSatang, 0);
  });

  test("an overpaid payment contributes the full amount actually transferred", async () => {
    // 150 baht arrived against a 100 baht bill. All 150 is physically in the fund; the extra 50
    // is the member's credit, a liability against the fund, not a reason to under-count the cash.
    await makePayment("paid", 15000, 10000);
    const summary = await getTreasurySummary(String(TEST_GROUP_ID));
    assert.equal(summary.collectedSatang, 15000);
  });

  test("an underpaid but approved payment contributes only what arrived", async () => {
    await makePayment("paid", 8000, 10000);
    const summary = await getTreasurySummary(String(TEST_GROUP_ID));
    assert.equal(summary.collectedSatang, 8000);
  });

  test("unsettled and rejected payments contribute nothing", async () => {
    // A rejected payment can retain a paidAmountSatang from an earlier approval, so the filter has
    // to key on status rather than on the amount being non-zero.
    await makePayment("unpaid", 0);
    await makePayment("pending_review", 0);
    await makePayment("rejected", 9999);
    const summary = await getTreasurySummary(String(TEST_GROUP_ID));
    assert.equal(summary.collectedSatang, 0);
    assert.equal(summary.centralBalanceSatang, 0);
  });

  test("a voided entry leaves both its total and the balance", async () => {
    const expense = await makeEntry("expense", 40000);
    const income = await makeEntry("income", 5000);
    await setOpeningBalance(100000);

    const before = await getTreasurySummary(String(TEST_GROUP_ID));
    assert.equal(before.totalExpenseSatang, 40000);
    assert.equal(before.centralBalanceSatang, 65000);

    await voidTreasuryEntry(String(TEST_GROUP_ID), expense._id, { id: String(new mongoose.Types.ObjectId()) }, "บันทึกผิด");

    const after = await getTreasurySummary(String(TEST_GROUP_ID));
    assert.equal(after.totalExpenseSatang, 0, "a voided expense stops counting");
    assert.equal(after.manualIncomeSatang, 5000, "the untouched income entry is unaffected");
    assert.equal(after.centralBalanceSatang, 105000, "the balance returns by exactly the void");

    // Voided rows stay in history — this is an append-only ledger, not a delete.
    const stored = await TreasuryEntryModel.findById(expense._id).lean();
    assert.equal(stored?.status, "voided");
    assert.equal(stored?.voidReason, "บันทึกผิด");
    assert.ok(stored?.voidedAt instanceof Date);
    assert.equal(String(income._id) !== String(expense._id), true);
  });

  test("expenses may exceed income — the fund is allowed to go negative", async () => {
    await makeEntry("expense", 20000);
    const summary = await getTreasurySummary(String(TEST_GROUP_ID));
    assert.equal(summary.centralBalanceSatang, -20000);
  });

  test("concurrent voids of the same entry: exactly one wins", async () => {
    // Without the conditional filter on status:"active", every caller would return a document and
    // each would write its own audit entry, so one expense would look voided several times over.
    const entry = await makeEntry("expense", 12345);
    const actor = { id: String(new mongoose.Types.ObjectId()) };

    const results = await Promise.all(
      Array.from({ length: 8 }, () => voidTreasuryEntry(String(TEST_GROUP_ID), entry._id, actor, "ยกเลิกพร้อมกัน"))
    );

    const winners = results.filter((result) => result !== null);
    assert.equal(winners.length, 1, "exactly one void may succeed");

    const summary = await getTreasurySummary(String(TEST_GROUP_ID));
    assert.equal(summary.totalExpenseSatang, 0);
    assert.equal(summary.centralBalanceSatang, 0, "the balance moves back exactly once");
  });

  test("each cohort summary uses only its own opening balance, payments, and entries", async () => {
    const other = await CohortGroupModel.create({
      cohortCode: "66",
      settings: { treasuryOpeningBalanceSatang: 20000 },
    });
    await PaymentModel.create({
      groupId: other._id,
      collectionId: new mongoose.Types.ObjectId(),
      userId: new mongoose.Types.ObjectId(),
      studentRecordId: new mongoose.Types.ObjectId(),
      originalAmountSatang: 10000,
      netAmountDueSatang: 10000,
      paidAmountSatang: 8000,
      status: "paid",
    });
    await TreasuryEntryModel.create({
      groupId: other._id,
      entryType: "expense",
      title: "ค่าอุปกรณ์",
      amountSatang: 5000,
      occurredOn: new Date("2026-07-01T00:00:00.000Z"),
      createdBy: new mongoose.Types.ObjectId(),
    });

    const ownSummary = await getTreasurySummary(String(TEST_GROUP_ID));
    const otherSummary = await getTreasurySummary(String(other._id));
    assert.equal(ownSummary.centralBalanceSatang, 0);
    assert.equal(otherSummary.openingBalanceSatang, 20000);
    assert.equal(otherSummary.collectedSatang, 8000);
    assert.equal(otherSummary.totalExpenseSatang, 5000);
    assert.equal(otherSummary.centralBalanceSatang, 23000);
  });
});
