import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { buildCollectionChartData, getActiveCollectionProgress, getIncomeSourceBreakdown, getTreasuryMonthlySeries } from "@/lib/reports/finance-charts";
import { getTreasurySummary } from "@/lib/treasury/summary";
import { CohortGroupModel, CollectionModel, PaymentModel, TreasuryEntryModel } from "@/lib/db/models";
import type { CollectionStatus, PaymentStatus, TreasuryEntryType } from "@/lib/constants";
import { clearCollections, connectTestDb, disconnectTestDb, TEST_GROUP_ID } from "../setup/test-db";

const now = new Date("2026-10-20T00:00:00Z");
const otherGroupId = new mongoose.Types.ObjectId();

async function payment(status: PaymentStatus, paid: number, date: string, options: {
  groupId?: mongoose.Types.ObjectId; collectionId?: mongoose.Types.ObjectId; due?: number; fallback?: boolean;
} = {}) {
  const document = await PaymentModel.create({
    groupId: options.groupId ?? TEST_GROUP_ID,
    collectionId: options.collectionId ?? new mongoose.Types.ObjectId(),
    userId: new mongoose.Types.ObjectId(), studentRecordId: new mongoose.Types.ObjectId(),
    originalAmountSatang: options.due ?? 10000, netAmountDueSatang: options.due ?? 10000,
    paidAmountSatang: paid, status, reviewedAt: options.fallback ? null : new Date(date),
  });
  if (options.fallback) {
    // Set an exact fallback timestamp without Mongoose's automatic updatedAt override.
    await PaymentModel.updateOne({ _id: document._id, groupId: document.groupId }, { $set: { updatedAt: new Date(date) } }, { timestamps: false });
  }
  return document;
}

async function entry(type: TreasuryEntryType, amount: number, date: string, options: {
  groupId?: mongoose.Types.ObjectId; status?: "active" | "voided";
} = {}) {
  return TreasuryEntryModel.create({
    groupId: options.groupId ?? TEST_GROUP_ID, entryType: type, amountSatang: amount,
    title: "รายการทดสอบ", occurredOn: new Date(date), status: options.status ?? "active",
    createdBy: new mongoose.Types.ObjectId(),
  });
}

async function collection(dueDate: Date, status: CollectionStatus = "active", groupId = TEST_GROUP_ID) {
  return CollectionModel.create({ groupId, title: "เก็บเงินทดสอบ", type: "urgent", amountPerMemberSatang: 10000, dueDate, status, memberSnapshot: [] });
}

describe("finance chart database projections", () => {
  before(connectTestDb);
  after(disconnectTestDb);
  beforeEach(async () => {
    await clearCollections("payments", "collections", "treasuryentries");
    await CohortGroupModel.updateOne({ _id: TEST_GROUP_ID }, { $set: { "settings.treasuryOpeningBalanceSatang": 5000 } });
  });

  test("monthly series isolates cohorts, excludes voided/non-cash activity, and preserves the live balance", async () => {
    await payment("paid", 1000, "2026-06-01T00:00:00Z");
    await entry("income", 500, "2026-06-01T00:00:00Z");
    await entry("expense", 200, "2026-06-01T00:00:00Z");
    await payment("paid", 2000, "2026-09-30T17:30:00Z"); // October 1 in Bangkok.
    await payment("paid", 300, "2026-08-01T00:00:00Z", { fallback: true });
    await entry("income", 400, "2026-08-02T00:00:00Z");
    await entry("expense", 100, "2026-08-03T00:00:00Z");
    await payment("paid", 700, "2027-01-01T00:00:00Z");
    await entry("income", 600, "2027-01-01T00:00:00Z");
    await entry("expense", 250, "2027-01-01T00:00:00Z");
    for (const status of ["unpaid", "rejected", "pending_review", "paid_by_credit"] as const) {
      await payment(status, 99999, "2026-08-01T00:00:00Z");
    }
    await entry("income", 99999, "2026-08-01T00:00:00Z", { status: "voided" });
    await entry("expense", 99999, "2026-08-01T00:00:00Z", { status: "voided" });
    await payment("paid", 99999, "2026-08-01T00:00:00Z", { groupId: otherGroupId });
    await entry("income", 99999, "2026-08-01T00:00:00Z", { groupId: otherGroupId });
    await entry("expense", 99999, "2026-08-01T00:00:00Z", { groupId: otherGroupId });

    const series = await getTreasuryMonthlySeries(String(TEST_GROUP_ID), 3, now);
    assert.deepEqual(series, [
      { month: "2026-08", incomeSatang: 700, expenseSatang: 100, balanceSatang: 6900 },
      { month: "2026-09", incomeSatang: 0, expenseSatang: 0, balanceSatang: 6900 },
      { month: "2026-10", incomeSatang: 3300, expenseSatang: 250, balanceSatang: 9950 },
    ]);
    const summary = await getTreasurySummary(String(TEST_GROUP_ID));
    assert.equal(series.at(-1)?.balanceSatang, summary.centralBalanceSatang);
    assert.deepEqual(await getIncomeSourceBreakdown(String(TEST_GROUP_ID)), {
      openingBalanceSatang: 5000, collectedSatang: 4000, manualIncomeSatang: 1500,
    });
  });

  test("empty months include the default twelve points and follow the Bangkok current month", async () => {
    const series = await getTreasuryMonthlySeries(String(TEST_GROUP_ID), undefined, new Date("2026-09-30T17:30:00Z"));
    assert.equal(series.length, 12);
    assert.equal(series[0].month, "2025-11");
    assert.equal(series.at(-1)?.month, "2026-10");
    assert.ok(series.every((point) => point.incomeSatang === 0 && point.expenseSatang === 0 && point.balanceSatang === 5000));
  });

  test("progress includes only own active collections, splits due-date boundaries, sorts and limits", async () => {
    const past = await collection(new Date(now.getTime() - 1));
    const exact = await collection(now);
    const future = await collection(new Date(now.getTime() + 1));
    const cancelled = await collection(new Date(now.getTime() - 3), "cancelled");
    const completed = await collection(new Date(now.getTime() - 2), "completed");
    const other = await collection(new Date(now.getTime() - 4), "active", otherGroupId);
    await payment("unpaid", 0, now.toISOString(), { collectionId: past._id, due: 1000 });
    await payment("rejected", 900, now.toISOString(), { collectionId: past._id, due: 2000 });
    await payment("pending_review", 999, now.toISOString(), { collectionId: past._id, due: 3000 });
    await payment("paid", 4500, now.toISOString(), { collectionId: past._id, due: 4000 });
    await payment("paid_by_credit", 500, now.toISOString(), { collectionId: past._id, due: 500 });
    await payment("unpaid", 0, now.toISOString(), { collectionId: exact._id, due: 6000 });
    await payment("rejected", 0, now.toISOString(), { collectionId: exact._id, due: 7000 });
    await payment("unpaid", 0, now.toISOString(), { collectionId: future._id, due: 8000 });
    for (const excluded of [cancelled, completed]) {
      await payment("unpaid", 0, now.toISOString(), { collectionId: excluded._id });
    }
    await payment("paid", 99999, now.toISOString(), { collectionId: other._id, groupId: otherGroupId });
    // Even a foreign-cohort payment pointing at an own collection must be excluded.
    await payment("paid", 99999, now.toISOString(), { collectionId: past._id, groupId: otherGroupId });
    const rows = await getActiveCollectionProgress(String(TEST_GROUP_ID), now);
    assert.deepEqual(rows.map((row) => row.id), [String(past._id), String(exact._id), String(future._id)]);
    assert.deepEqual(rows[0], {
      id: String(past._id), title: past.title, dueDate: past.dueDate.toISOString(),
      paidSatang: 5000, pendingReviewSatang: 3000, outstandingSatang: 0, overdueSatang: 3000,
    });
    assert.equal(rows[1].outstandingSatang, 13000);
    assert.equal(rows[1].overdueSatang, 0);
    assert.equal(rows[2].outstandingSatang, 8000);
    assert.deepEqual(await getActiveCollectionProgress(String(TEST_GROUP_ID), now, 1), [rows[0]]);
    assert.deepEqual(await getActiveCollectionProgress(String(TEST_GROUP_ID), now, 0), []);
  });

  test("empty active collections remain visible with zero progress", async () => {
    const empty = await collection(now);
    const [row] = await getActiveCollectionProgress(String(TEST_GROUP_ID), now);
    assert.equal(row.id, String(empty._id));
    assert.equal(row.paidSatang + row.pendingReviewSatang + row.outstandingSatang + row.overdueSatang, 0);
  });
});

describe("buildCollectionChartData (pure)", () => {
  const payments = [
    { status: "paid" as const, netAmountDueSatang: 100, paidAmountSatang: 150, reviewedAt: new Date("2026-10-01T17:30:00Z") },
    { status: "paid" as const, netAmountDueSatang: 100, paidAmountSatang: 200, reviewedAt: new Date("2026-09-30T17:30:00Z") },
    { status: "paid" as const, netAmountDueSatang: 100, paidAmountSatang: 300, reviewedAt: null, updatedAt: new Date("2026-10-01T01:00:00Z") },
    ...(["paid_by_credit", "pending_review", "unpaid", "rejected"] as const).map((status) => ({ status, netAmountDueSatang: 100, paidAmountSatang: 999 })),
  ];

  test("counts partition payments and timeline is cumulative, cash-only, sorted and Bangkok-day bucketed", () => {
    const data = buildCollectionChartData({ status: "active", dueDate: new Date(now.getTime() - 1) }, payments, now);
    assert.equal(data.targetSatang, 700);
    assert.deepEqual(data.statusCounts, { paid: 3, paid_by_credit: 1, pending_review: 1, unpaid: 0, rejected: 0, overdue: 2 });
    assert.equal(Object.values(data.statusCounts).reduce((a, b) => a + b, 0), payments.length);
    assert.deepEqual(data.timeline, [
      { date: "2026-10-01", cumulativePaidSatang: 500 },
      { date: "2026-10-02", cumulativePaidSatang: 650 },
    ]);
  });

  test("at the exact due date unpaid/rejected remain separate; cancelled/completed preserve counts and status", () => {
    for (const status of ["active", "cancelled", "completed"] as const) {
      const data = buildCollectionChartData({ status, dueDate: now }, payments, now);
      assert.equal(data.collectionStatus, status);
      assert.equal(data.statusCounts.unpaid, 1);
      assert.equal(data.statusCounts.rejected, 1);
      assert.equal(data.statusCounts.overdue, 0);
      assert.equal(Object.values(data.statusCounts).reduce((a, b) => a + b, 0), payments.length);
    }
  });

  test("empty payments return empty counts and timeline", () => {
    assert.deepEqual(buildCollectionChartData({ status: "active", dueDate: now }, [], now), {
      collectionStatus: "active", targetSatang: 0,
      statusCounts: { paid: 0, paid_by_credit: 0, pending_review: 0, unpaid: 0, rejected: 0, overdue: 0 }, timeline: [],
    });
  });
});
