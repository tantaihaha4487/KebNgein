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
    });
  });
});
