import mongoose from "mongoose";
import { PaymentModel } from "@/lib/db/models";
import { dbConnect } from "@/lib/db/connect";
import { OVERDUE_PERSISTED_STATUSES } from "@/lib/billing/overdue";

export type AdminDashboardSummary = {
  totalExpectedSatang: number;
  totalPaidSatang: number;
  totalOutstandingSatang: number;
  overdueCount: number;
};

type PaymentSummaryGroup = {
  _id: string;
  expectedSatang: number;
  paidSatang: number;
  overdueCount: number;
};

/**
 * Requirement §21: summarize active collections in one payment aggregation. The overdue branch
 * deliberately mirrors isOverdue(): due date has passed and persisted status is unpaid/rejected.
 * It is derived here for the dashboard and is never written back to Payment.status.
 */
export async function getAdminDashboardSummary(groupId: string, now: Date = new Date()): Promise<AdminDashboardSummary> {
  await dbConnect();
  const groups = await PaymentModel.aggregate<PaymentSummaryGroup>([
    { $match: { groupId: new mongoose.Types.ObjectId(groupId) } },
    {
      $lookup: {
        from: "collections",
        localField: "collectionId",
        foreignField: "_id",
        as: "collection",
      },
    },
    { $unwind: "$collection" },
    { $match: { "collection.status": "active" } },
    {
      $group: {
        _id: "$status",
        expectedSatang: { $sum: "$netAmountDueSatang" },
        paidSatang: {
          $sum: {
            $cond: [{ $in: ["$status", ["paid", "paid_by_credit"]] }, "$paidAmountSatang", 0],
          },
        },
        // Keep this predicate in lockstep with OVERDUE_PERSISTED_STATUSES and isOverdue().
        overdueCount: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $lt: ["$collection.dueDate", now] },
                  { $in: ["$status", OVERDUE_PERSISTED_STATUSES] },
                ],
              },
              1,
              0,
            ],
          },
        },
      },
    },
  ]);

  const totalExpectedSatang = groups.reduce((sum, group) => sum + group.expectedSatang, 0);
  const totalPaidSatang = groups.reduce((sum, group) => sum + group.paidSatang, 0);
  return {
    totalExpectedSatang,
    totalPaidSatang,
    // An overpayment cannot turn an outstanding figure into a negative amount.
    totalOutstandingSatang: Math.max(0, totalExpectedSatang - totalPaidSatang),
    overdueCount: groups.reduce((sum, group) => sum + group.overdueCount, 0),
  };
}
