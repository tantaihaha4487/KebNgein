import mongoose from "mongoose";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel, TreasuryEntryModel } from "@/lib/db/models";
import { getCohortSettings } from "@/lib/cohorts";
import { TIMEZONE, type PaymentStatus } from "@/lib/constants";
import { getDisplayPaymentStatus, isOverdue } from "@/lib/billing/overdue";
import { getTreasurySummary } from "@/lib/treasury/summary";
import type {
  TreasuryMonthPoint, IncomeSourceBreakdown, CollectionProgressRow,
  CollectionChartData, PaymentStatusCounts,
} from "@/lib/reports/finance-chart-types";

function emptyStatusCounts(): PaymentStatusCounts {
  return { paid: 0, paid_by_credit: 0, pending_review: 0, unpaid: 0, rejected: 0, overdue: 0 };
}

const bangkokDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit",
});

function dateKey(date: Date): string {
  const parts = bangkokDate.formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)!.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** Future-dated activity is folded into the last month so its balance equals the live fund. */
export async function getTreasuryMonthlySeries(
  groupId: string, months = 12, now = new Date(),
): Promise<TreasuryMonthPoint[]> {
  if (!Number.isInteger(months) || months < 1) throw new RangeError("months must be a positive integer");
  const currentMonth = dateKey(now).slice(0, 7);
  const [year, month] = currentMonth.split("-").map(Number);
  const points: TreasuryMonthPoint[] = Array.from({ length: months }, (_, index) => ({
    month: new Date(Date.UTC(year, month - months + index, 1)).toISOString().slice(0, 7),
    incomeSatang: 0, expenseSatang: 0, balanceSatang: 0,
  }));
  await dbConnect();
  const objectId = new mongoose.Types.ObjectId(groupId);
  const [settings, payments, entries] = await Promise.all([
    getCohortSettings(groupId),
    PaymentModel.aggregate<{ _id: string; total: number }>([
      { $match: { groupId: objectId, status: "paid" } },
      { $group: {
        _id: { $dateToString: { format: "%Y-%m", timezone: TIMEZONE, date: { $ifNull: ["$reviewedAt", "$updatedAt"] } } },
        total: { $sum: "$paidAmountSatang" },
      } },
    ]),
    TreasuryEntryModel.aggregate<{ _id: { month: string; type: string }; total: number }>([
      { $match: { groupId: objectId, status: "active" } },
      { $group: {
        _id: { month: { $dateToString: { format: "%Y-%m", timezone: TIMEZONE, date: "$occurredOn" } }, type: "$entryType" },
        total: { $sum: "$amountSatang" },
      } },
    ]),
  ]);
  let balance = settings.treasuryOpeningBalanceSatang ?? 0;
  const byMonth = new Map(points.map((point) => [point.month, point]));
  const add = (key: string, amount: number, type: "incomeSatang" | "expenseSatang") => {
    if (key < points[0].month) {
      balance += type === "incomeSatang" ? amount : -amount;
    } else {
      const point = byMonth.get(key > currentMonth ? currentMonth : key)!;
      point[type] += amount;
    }
  };
  for (const row of payments) add(row._id, row.total, "incomeSatang");
  for (const row of entries) add(row._id.month, row.total, row._id.type === "income" ? "incomeSatang" : "expenseSatang");
  for (const point of points) {
    balance += point.incomeSatang - point.expenseSatang;
    point.balanceSatang = balance;
  }
  return points;
}

export async function getIncomeSourceBreakdown(groupId: string): Promise<IncomeSourceBreakdown> {
  const { openingBalanceSatang, collectedSatang, manualIncomeSatang } = await getTreasurySummary(groupId);
  return { openingBalanceSatang, collectedSatang, manualIncomeSatang };
}

export async function getActiveCollectionProgress(
  groupId: string, now = new Date(), limit = 8,
): Promise<CollectionProgressRow[]> {
  if (!Number.isInteger(limit) || limit < 0) throw new RangeError("limit must be a non-negative integer");
  if (limit === 0) return [];
  await dbConnect();
  const objectId = new mongoose.Types.ObjectId(groupId);
  const collections = await CollectionModel.find({ groupId: objectId, status: "active" })
    .select("title dueDate").sort({ dueDate: 1, _id: 1 }).limit(limit).lean();
  if (collections.length === 0) return [];
  const groups = await PaymentModel.aggregate<{
    _id: { collectionId: mongoose.Types.ObjectId; status: PaymentStatus }; paid: number; due: number;
  }>([
    { $match: { groupId: objectId, collectionId: { $in: collections.map((c) => c._id) } } },
    { $group: { _id: { collectionId: "$collectionId", status: "$status" }, paid: { $sum: "$paidAmountSatang" }, due: { $sum: "$netAmountDueSatang" } } },
  ]);
  const rows = new Map(collections.map((c) => [String(c._id), {
    id: String(c._id), title: c.title, dueDate: c.dueDate.toISOString(),
    paidSatang: 0, pendingReviewSatang: 0, outstandingSatang: 0, overdueSatang: 0,
  }]));
  for (const group of groups) {
    const row = rows.get(String(group._id.collectionId))!;
    const status = group._id.status;
    if (status === "paid" || status === "paid_by_credit") row.paidSatang += group.paid;
    else if (status === "pending_review") row.pendingReviewSatang += group.due;
    else if (status === "unpaid" || status === "rejected") {
      row[isOverdue(status, new Date(row.dueDate), now) ? "overdueSatang" : "outstandingSatang"] += group.due;
    }
  }
  return [...rows.values()];
}

/** Pure projection of the collection detail page's already-loaded payments. */
export function buildCollectionChartData(
  collection: { status: CollectionChartData["collectionStatus"]; dueDate: Date },
  payments: Array<{
    status: PaymentStatus; netAmountDueSatang: number; paidAmountSatang: number;
    reviewedAt?: Date | null; updatedAt?: Date;
  }>,
  now = new Date(),
): CollectionChartData {
  const statusCounts = emptyStatusCounts();
  const daily = new Map<string, number>();
  let targetSatang = 0;
  for (const payment of payments) {
    statusCounts[getDisplayPaymentStatus(payment.status, collection.dueDate, now)]++;
    targetSatang += payment.netAmountDueSatang;
    const receivedAt = payment.reviewedAt ?? payment.updatedAt;
    if (payment.status === "paid" && receivedAt) {
      const day = dateKey(receivedAt);
      daily.set(day, (daily.get(day) ?? 0) + payment.paidAmountSatang);
    }
  }
  let cumulativePaidSatang = 0;
  const timeline = [...daily].sort(([a], [b]) => a.localeCompare(b)).map(([date, amount]) => {
    cumulativePaidSatang += amount;
    return { date, cumulativePaidSatang };
  });
  return { collectionStatus: collection.status, targetSatang, statusCounts, timeline };
}
