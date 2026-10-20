import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { getAdminDashboardSummary } from "@/lib/billing/dashboard-summary";
import { CollectionModel, PaymentModel } from "@/lib/db/models";
import { clearCollections, connectTestDb, disconnectTestDb, TEST_GROUP_ID } from "../setup/test-db";
import type { PaymentStatus } from "@/lib/constants";

describe("getAdminDashboardSummary", () => {
  before(connectTestDb);
  after(disconnectTestDb);
  beforeEach(() => clearCollections("collections", "payments"));

  test("aggregates active collections and derives overdue only for open persisted statuses", async () => {
    const now = new Date("2026-07-26T00:00:00.000Z");
    const active = await CollectionModel.create({
      groupId: TEST_GROUP_ID,
      type: "urgent",
      title: "รายการเปิดอยู่",
      amountPerMemberSatang: 10000,
      dueDate: new Date("2026-07-25T00:00:00.000Z"),
      status: "active",
      memberSnapshot: [],
    });
    const inactive = await CollectionModel.create({
      groupId: TEST_GROUP_ID,
      type: "urgent",
      title: "รายการปิดแล้ว",
      amountPerMemberSatang: 50000,
      dueDate: new Date("2026-07-25T00:00:00.000Z"),
      status: "completed",
      memberSnapshot: [],
    });
    const cancelled = await CollectionModel.create({
      groupId: TEST_GROUP_ID,
      type: "urgent",
      title: "รายการยกเลิกแล้ว",
      amountPerMemberSatang: 40000,
      dueDate: new Date("2026-07-24T00:00:00.000Z"),
      status: "cancelled",
      memberSnapshot: [],
    });
    const makePayment = (collectionId: mongoose.Types.ObjectId, status: PaymentStatus, due: number, paid = 0) =>
      PaymentModel.create({
        groupId: TEST_GROUP_ID,
        collectionId,
        userId: new mongoose.Types.ObjectId(),
        studentRecordId: new mongoose.Types.ObjectId(),
        originalAmountSatang: due,
        netAmountDueSatang: due,
        paidAmountSatang: paid,
        status,
      });

    await makePayment(active._id, "unpaid", 10000);
    await makePayment(active._id, "rejected", 5000);
    await makePayment(active._id, "paid", 20000, 18000);
    await makePayment(inactive._id, "unpaid", 50000);
    await makePayment(cancelled._id, "unpaid", 40000);

    assert.deepEqual(await getAdminDashboardSummary(String(TEST_GROUP_ID), now), {
      totalExpectedSatang: 35000,
      totalPaidSatang: 18000,
      totalOutstandingSatang: 17000,
      overdueCount: 2,
      statusCounts: { paid: 1, paid_by_credit: 0, pending_review: 0, unpaid: 0, rejected: 0, overdue: 2 },
    });
  });

  test("statusCounts partition paid, credit, pending, open and overdue payments", async () => {
    const now = new Date("2026-10-20T00:00:00Z");
    const makeCollection = (dueDate: Date) => CollectionModel.create({
      groupId: TEST_GROUP_ID, type: "urgent", title: "ทดสอบสถานะ",
      amountPerMemberSatang: 10000, dueDate, status: "active", memberSnapshot: [],
    });
    const past = await makeCollection(new Date(now.getTime() - 1));
    const current = await makeCollection(now);
    for (const collection of [past, current]) {
      for (const status of ["paid", "paid_by_credit", "pending_review", "unpaid", "rejected"] as const) {
        await PaymentModel.create({
          groupId: TEST_GROUP_ID, collectionId: collection._id,
          userId: new mongoose.Types.ObjectId(), studentRecordId: new mongoose.Types.ObjectId(),
          originalAmountSatang: 10000, netAmountDueSatang: 10000, paidAmountSatang: 0, status,
        });
      }
    }
    const summary = await getAdminDashboardSummary(String(TEST_GROUP_ID), now);
    assert.deepEqual(summary.statusCounts, {
      paid: 2, paid_by_credit: 2, pending_review: 2, unpaid: 1, rejected: 1, overdue: 2,
    });
    assert.equal(Object.values(summary.statusCounts).reduce((sum, count) => sum + count, 0), 10);
    assert.equal(summary.statusCounts.overdue, summary.overdueCount);
  });

});
